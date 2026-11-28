import { useEffect, useState } from 'react';
import { MarkdownCopyButton } from './MarkdownCopyButton.js';

interface MarkdownDiagramProps {
  svg?: unknown;
  source?: unknown;
  width?: unknown;
  height?: unknown;
  caption?: unknown;
  label?: unknown;
  error?: unknown;
  node?: unknown;
}

export function MarkdownDiagram({
  svg,
  source,
  width,
  height,
  error,
  caption,
  label,
}: MarkdownDiagramProps) {
  const text = typeof source === 'string' ? source : '';
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (typeof svg !== 'string' || !svg.trim()) {
      setUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [svg]);
  const size = {
    ...(typeof width === 'number' && Number.isFinite(width) && width > 0 ? { width } : {}),
    ...(typeof height === 'number' && Number.isFinite(height) && height > 0 ? { height } : {}),
  };
  if (!url) {
    return (
      <figure
        className="markdown-diagram markdown-diagram--failed"
        id={typeof label === 'string' ? label : undefined}
      >
        {typeof error === 'string' && error ? (
          <p className="markdown-diagram-error">{error}</p>
        ) : null}
        <pre>
          <code>{text}</code>
        </pre>
        <MarkdownCopyButton text={text} label="复制图表源码" />
        {typeof caption === 'string' && caption ? <figcaption>{caption}</figcaption> : null}
      </figure>
    );
  }
  return (
    <figure className="markdown-diagram" id={typeof label === 'string' ? label : undefined}>
      <MarkdownCopyButton text={text} label="复制图表源码" />
      <img
        className="markdown-diagram-image"
        src={url}
        alt="Mermaid 图表"
        decoding="async"
        {...size}
      />
      {typeof caption === 'string' && caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
