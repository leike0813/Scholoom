import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const snippet = createRequire(
  createRequire(require.resolve('@embedpdf/react-pdf-viewer')).resolve('@embedpdf/snippet'),
);
const engine = createRequire(snippet.resolve('@embedpdf/engines'));
const fontFiles = [
  [0, 'latin', 'NotoSans-Regular.ttf'],
  [128, 'jp', 'NotoSansJP-Regular.otf'],
  [129, 'kr', 'NotoSansKR-Regular.otf'],
  [134, 'sc', 'NotoSansHans-Regular.otf'],
  [136, 'tc', 'NotoSansHant-Regular.otf'],
  [177, 'hebrew', 'NotoSansHebrew-Regular.ttf'],
  [178, 'arabic', 'NotoNaskhArabic-Regular.ttf'],
];

async function build() {
  const files = new Map();
  files.set('pdfium.wasm', require.resolve('@embedpdf/pdfium/pdfium.wasm'));
  const fontNames = new Map();
  for (const [charset, script, filename] of fontFiles) {
    const root = join(dirname(engine.resolve(`@embedpdf/fonts-${script}`)), '..');
    files.set(filename, join(root, 'fonts', filename));
    files.set(`LICENSE-fonts-${script}.txt`, join(root, 'LICENSE'));
    fontNames.set(charset, filename);
  }
  const pdfiumRoot = join(dirname(require.resolve('@embedpdf/pdfium')), '..');
  files.set('LICENSE-EmbedPDF.txt', join(pdfiumRoot, 'LICENSE'));
  files.set('LICENSE-PDFium.txt', join(pdfiumRoot, 'LICENSE.pdfium'));
  const dist = fileURLToPath(new URL('./dist/', import.meta.url));
  await mkdir(join(dist, 'pdf-assets'), { recursive: true });
  for (const [filename, path] of files) await copyFile(path, join(dist, 'pdf-assets', filename));
  const url = (filename) =>
    `new URL(${JSON.stringify(`./pdf-assets/${filename}`)}, import.meta.url).href`;
  const fonts = [...fontNames].map(([charset, filename]) => `${charset}:${url(filename)}`);
  const licenses = [...files.keys()].filter((filename) => filename.endsWith('.txt')).map(url);
  await writeFile(
    join(dist, 'pdf-assets.js'),
    `export default {wasmUrl:${url('pdfium.wasm')},fontFallback:{fonts:{${fonts.join(',')}},defaultFont:${url('NotoSans-Regular.ttf')}},licenses:[${licenses.join(',')}]};\n`,
  );
}

await build();
