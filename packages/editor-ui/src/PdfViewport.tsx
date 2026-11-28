import { LockModeType, PDFViewer, type PDFViewerConfig } from '@embedpdf/react-pdf-viewer';
import type { ResourceDescriptor } from '@scholoom/protocol/resources';
import { sameResourceRef } from '@scholoom/protocol/resources';
import { useMemo } from 'react';
import assets from './pdf-assets.js';
import type { EditorResourcePort } from './ports.js';

export type { EditorResourcePort } from './ports.js';
export { assets as pdfAssets };

export const pdfColors = {
  background: {
    app: 'var(--surface)',
    surface: 'var(--bg)',
    surfaceAlt: 'var(--surface)',
    elevated: 'var(--elevated)',
    input: 'var(--bg)',
  },
  foreground: {
    primary: 'var(--text-primary)',
    secondary: 'var(--text-secondary)',
    muted: 'var(--text-tertiary)',
  },
  border: { default: 'var(--border)', subtle: 'var(--border)', strong: 'var(--border-strong)' },
  accent: {
    primary: 'var(--accent)',
    primaryHover: 'var(--accent)',
    primaryActive: 'var(--accent)',
    primaryLight: 'var(--surface-active)',
  },
  interactive: {
    hover: 'var(--surface-hover)',
    active: 'var(--surface-active)',
    selected: 'var(--surface-active)',
    focus: 'var(--accent)',
    focusRing: 'var(--accent)',
  },
};

export function RenderedPdf({ url }: { url: string }) {
  const config = useMemo<PDFViewerConfig>(
    () => ({
      src: url,
      wasmUrl: new URL(assets.wasmUrl, window.location.href).href,
      fontFallback: {
        defaultFont: new URL(assets.fontFallback.defaultFont, window.location.href).href,
        fonts: Object.fromEntries(
          Object.entries(assets.fontFallback.fonts).map(([charset, value]) => [
            charset,
            new URL(value, window.location.href).href,
          ]),
        ),
      },
      fonts: { ui: null, signature: null },
      stamp: { libraries: [], manifests: [], defaultLibrary: false },
      theme: { preference: 'system', light: pdfColors, dark: pdfColors },
      annotations: { autoCommit: false, locked: { type: LockModeType.All } },
      form: { withForms: false },
      render: { withForms: false },
      disabledCategories: [
        'annotation',
        'redaction',
        'stamp',
        'signature',
        'form',
        'document-open',
        'print',
        'export',
      ],
    }),
    [url],
  );
  return (
    <section className="pdf-viewer" aria-label="排版 PDF">
      <PDFViewer config={config} />
    </section>
  );
}

export type PreparedPdf = { url: string; release(): void };
export async function preparePdfResource(
  resource: ResourceDescriptor,
  port: EditorResourcePort,
  signal: AbortSignal,
  verifyDocument = true,
): Promise<PreparedPdf> {
  if (verifyDocument) await port.document(resource, 'pdfInfo', {});
  const parts: BlobPart[] = [];
  let offset = 0;
  for (;;) {
    signal.throwIfAborted();
    const result = await port.read({
      ref: resource.ref,
      basis: resource.basis,
      encoding: 'base64',
      offset,
      limit: 262144,
    });
    signal.throwIfAborted();
    if (
      !sameResourceRef(result.ref, resource.ref) ||
      result.unit !== 'byte' ||
      result.offset !== offset ||
      result.basis !== resource.basis
    )
      throw new Error('材料依据或读取位置已变化。');
    const bytes = Uint8Array.from(atob(result.data), (char) => char.charCodeAt(0));
    if (result.size > 134217728 || offset + bytes.length > result.size)
      throw new Error('PDF超过128MiB读取上限。');
    parts.push(bytes);
    if (result.nextOffset === undefined) {
      if (offset + bytes.length !== result.size) throw new Error('PDF读取不完整。');
      break;
    }
    if (!bytes.length || result.nextOffset !== offset + bytes.length)
      throw new Error('材料读取位置未推进。');
    offset = result.nextOffset;
  }
  const fresh = await port.describe(resource.ref);
  signal.throwIfAborted();
  if (
    !sameResourceRef(fresh.ref, resource.ref) ||
    fresh.basis !== resource.basis ||
    !fresh.capabilities.read
  )
    throw new Error('材料版本或权限已变化。');

  const url = URL.createObjectURL(new Blob(parts, { type: 'application/pdf' }));
  return { url, release: () => URL.revokeObjectURL(url) };
}
