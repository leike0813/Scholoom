import { cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const source = new URL('./', import.meta.url);
const output = new URL('./dist/', import.meta.url);
await mkdir(output, { recursive: true });
for (const path of ['resources/', 'third-party/', 'UPSTREAM.md']) {
  await cp(new URL(path, source), new URL(path, output), { recursive: true });
}
await cp(new URL('vendor/quarto/LICENSE', source), new URL('QUARTO-LICENSE', output));

// Preserve the fixed, patched CJS writer in local candidates and product builds.
const require = createRequire(import.meta.url);
const plugin = dirname(require.resolve('@citation-js/plugin-ris/package.json'));
await cp(join(plugin, 'package.json'), new URL('ris-plugin/package.json', output));
await cp(join(plugin, 'lib'), new URL('ris-plugin/lib/', output), { recursive: true });
