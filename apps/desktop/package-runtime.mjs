import { access, chmod, copyFile, cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

async function assertAbsent(path) {
  try {
    await access(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Unexpected Cargo build directory in package: ${path}`);
}

export default async function preserveRuntime({ appOutDir, packager }) {
  const editor = join(
    packager.getResourcesDir(appOutDir),
    'app.asar.unpacked/node_modules/@scholoom/editor',
  );
  await access(join(editor, 'dist/ris-writer-entry.js'));
  await assertAbsent(join(editor, 'native/typst/target'));
  if (packager.platform.nodeName !== 'darwin') {
    const name = packager.platform.nodeName === 'win32' ? 'scholoom-typst.exe' : 'scholoom-typst';
    const destination = join(editor, 'dist/native', name);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(
      new URL(`../../packages/editor/dist/native/${name}`, import.meta.url),
      destination,
    );
    if (packager.platform.nodeName !== 'win32') await chmod(destination, 0o755);
    await cp(
      new URL('../../packages/editor/dist/native/licenses/', import.meta.url),
      join(editor, 'dist/native/licenses'),
      { recursive: true, force: true },
    );
  }
  await cp(
    new URL('../../packages/editor/third-party/diagrams/', import.meta.url),
    join(editor, 'third-party/diagrams'),
    { recursive: true },
  );
  await cp(
    new URL('../../packages/editor/third-party/ris-writer/', import.meta.url),
    join(editor, 'third-party/ris-writer'),
    { recursive: true },
  );
  await access(
    join(
      packager.getResourcesDir(appOutDir),
      'app.asar.unpacked/node_modules/@scholoom/platform/dist',
      packager.platform.nodeName === 'win32' ? 'process-scope.exe' : 'process-scope',
    ),
  );
  const harness = createRequire(new URL('../../packages/harness/package.json', import.meta.url));
  const graph = createRequire(harness.resolve('@langchain/langgraph'));
  const sdk = graph.resolve('@langchain/langgraph-sdk');
  // The SDK ships bundled code under dist/node_modules, which the packager omits as dependencies.
  await cp(
    join(dirname(sdk), 'node_modules'),
    join(
      packager.getResourcesDir(appOutDir),
      'app.asar.unpacked/node_modules/@langchain/langgraph-sdk/dist/node_modules',
    ),
    { recursive: true },
  );
}
