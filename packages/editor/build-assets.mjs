import { cp, mkdir, rm } from 'node:fs/promises';

const source = new URL('./', import.meta.url);
const output = new URL('./dist/', import.meta.url);
await mkdir(output, { recursive: true });
for (const path of ['ris-plugin/', 'third-party/ris-writer/'])
  await rm(new URL(path, output), { recursive: true, force: true });
for (const path of ['resources/', 'third-party/', 'UPSTREAM.md']) {
  await cp(new URL(path, source), new URL(path, output), { recursive: true });
}
await cp(new URL('vendor/quarto/LICENSE', source), new URL('QUARTO-LICENSE', output));
