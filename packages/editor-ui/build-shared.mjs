import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const shared = new URL('../editor/', import.meta.url);
const dist = new URL('./dist/', import.meta.url);
const directory = fileURLToPath(new URL('./', import.meta.url));
await mkdir(dist, { recursive: true });
const paths = [
  'diagrams',
  'report-dom',
  'report-presentation',
  'report-style-assets',
  'report-styles',
];
for (const name of paths)
  await cp(new URL(`src/${name}.ts`, shared), new URL(`src/${name}.ts`, import.meta.url));
await cp(new URL('vendor/quarto/LICENSE', shared), new URL('QUARTO-LICENSE', dist));
await cp(new URL('UPSTREAM.md', shared), new URL('UPSTREAM.md', dist));
await cp(new URL('third-party/diagrams/', shared), new URL('third-party/diagrams/', dist), {
  recursive: true,
});
await cp(
  new URL('./third-party/markdown-preview/', import.meta.url),
  new URL('third-party/markdown-preview/', dist),
  { recursive: true },
);
const theme = await readFile(
  new URL('../../apps/desktop/src/renderer/src/styles.css', import.meta.url),
  'utf8',
);
const defaultTokens = theme.match(/^\.product-workbench \{([\s\S]*?)--app-min-width:/m)?.[1];
const darkTokens = theme.match(/^\.product-workbench\[data-theme="dark"\] \{([\s\S]*?)\n\}/m)?.[1];
if (!defaultTokens || !darkTokens) throw new Error('Editor theme tokens are missing.');
const scope = ':where(.scholoom-editor-ui)';
const styles = await readFile(new URL('./src/styles.css', import.meta.url), 'utf8');
await writeFile(
  new URL('styles.css', dist),
  `@import "katex/dist/katex.min.css";\n@import "./quarto.css";\n` +
    `${scope} {${defaultTokens}  --tabgroup-min: 320px;\n}\n` +
    `@media (prefers-color-scheme: dark) { ${scope}:not([data-theme="light"]) {${darkTokens}\n} }\n` +
    `${scope}[data-theme="dark"] {${darkTokens}\n}\n` +
    styles,
);
await cp(new URL('./src/pdf-assets.d.ts', import.meta.url), new URL('pdf-assets.d.ts', dist));
await writeFile(new URL('styles.d.ts', dist), 'export {};\n');

// Keep JSX CSS parsing and the worker's DOM-free exports independent of the host bundler.
const preview = await build({
  absWorkingDir: directory,
  entryPoints: {
    'preview-jsx': fileURLToPath(import.meta.resolve('hast-util-to-jsx-runtime')),
    'markdown-worker-bundle': fileURLToPath(new URL('./src/markdown-worker.ts', import.meta.url)),
  },
  outdir: fileURLToPath(dist),
  bundle: true,
  conditions: ['worker'],
  format: 'esm',
  platform: 'browser',
  target: 'es2023',
  minify: true,
  metafile: true,
});
const packageRoots = new Set(
  Object.keys(preview.metafile.inputs)
    .map((input) => {
      const path = resolve(directory, input).replaceAll('\\', '/');
      return /^(.+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//u.exec(path)?.[1];
    })
    .filter(Boolean),
);
for (const root of packageRoots) {
  const { name } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const target = fileURLToPath(new URL(`preview-licenses/${name}/`, dist));
  await mkdir(target, { recursive: true });
  for (const file of await readdir(root)) {
    if (/^(?:license|notice)(?:[._-].*)?$/iu.test(file))
      await cp(join(root, file), join(target, file));
  }
}
