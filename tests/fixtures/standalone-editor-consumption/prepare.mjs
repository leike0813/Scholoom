import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';

const [candidate, consumer, kind, shell] = process.argv
  .slice(2)
  .map((arg, index) => (index === 2 ? arg : resolve(arg)));
assert(
  candidate && consumer && ['service', 'ui', 'combined'].includes(kind),
  'Usage: prepare.mjs <candidate> <empty consumer> <service|ui|combined> [workbench shell candidate]',
);
const repository = realpathSync(new URL('../../../', import.meta.url));
mkdirSync(consumer, { recursive: true });
assert(
  !realpathSync(consumer).startsWith(repository + sep) && realpathSync(consumer) !== repository,
  'Use an empty directory outside the repository.',
);
assert.equal(readdirSync(consumer).length, 0);
const manifest = JSON.parse(readFileSync(join(candidate, 'candidate.json'), 'utf8'));
const includeUi = kind !== 'service';
const includeService = kind !== 'ui';
const overrides = {};
for (const [name, { filename }] of Object.entries(manifest.packages)) {
  if (
    ![
      '@scholoom/broker',
      '@scholoom/editor',
      '@scholoom/editor-ui',
      '@scholoom/platform',
      '@scholoom/protocol',
    ].includes(name) ||
    (name === '@scholoom/editor' && !includeService) ||
    (name === '@scholoom/editor-ui' && !includeUi)
  )
    continue;
  copyFileSync(join(candidate, filename), join(consumer, filename));
  overrides[name] = `file:./${filename}`;
}
const version = manifest.version;
const dependencies = { '@scholoom/protocol': version };
if (includeService)
  Object.assign(dependencies, {
    '@scholoom/editor': version,
    '@scholoom/platform': version,
  });
if (includeUi)
  Object.assign(dependencies, {
    '@scholoom/editor-ui': version,
    react: '19.3.0',
    'react-dom': '19.3.0',
  });
if (shell) {
  const candidate = JSON.parse(readFileSync(join(shell, 'candidate.json'), 'utf8'));
  const { filename } = candidate.packages['@scholoom/workbench-shell'];
  copyFileSync(join(shell, filename), join(consumer, filename));
  overrides['@scholoom/workbench-shell'] = `file:./${filename}`;
  dependencies['@scholoom/workbench-shell'] = candidate.version;
}
const fixture = new URL('./', import.meta.url);
const files = includeService ? ['disk-project.mjs', 'service.mjs'] : [];
if (includeUi)
  files.push('index.html', 'entry.tsx', 'tsconfig.json', 'vite.config.ts', 'fixture-shell.tsx');
if (kind === 'combined') files.push('server.mjs', 'electron.cjs');
for (const name of files) copyFileSync(new URL(name, fixture), join(consumer, name));
if (includeUi && shell)
  copyFileSync(
    new URL('workbench-fixture-shell.tsx', fixture),
    join(consumer, 'fixture-shell.tsx'),
  );
writeFileSync(
  join(consumer, 'package.json'),
  JSON.stringify(
    {
      name: `standalone-editor-${kind}`,
      private: true,
      type: 'module',
      dependencies,
      ...(includeUi
        ? {
            devDependencies: {
              '@types/react': '19.3.0',
              '@types/react-dom': '19.3.0',
              typescript: '7.0.2',
              vite: '7.3.6',
            },
          }
        : {}),
    },
    null,
    2,
  ),
);
writeFileSync(
  join(consumer, 'pnpm-workspace.yaml'),
  [
    'packages: []',
    'autoInstallPeers: false',
    'overrides:',
    ...Object.entries(overrides).map(([name, value]) => `  '${name}': ${value}`),
    '',
  ].join('\n'),
);
const run = (args, capture = false) =>
  execFileSync('pnpm', args, {
    cwd: consumer,
    encoding: 'utf8',
    env: { ...process.env, CI: '1' },
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
run(['install', '--ignore-scripts']);
const tree = run(['list', '--prod', '--depth', 'Infinity', '--json'], true);
writeFileSync(join(consumer, 'production-tree.json'), tree);
const treeNames = new Set();
const collect = (deps = {}) => {
  for (const [name, value] of Object.entries(deps)) {
    treeNames.add(name);
    collect(value.dependencies);
  }
};
for (const root of JSON.parse(tree)) collect(root.dependencies);
for (const name of ['desktop', 'library', 'harness', 'models'])
  assert(!treeNames.has(`@scholoom/${name}`));
if (!includeUi) assert(!treeNames.has('react') && !treeNames.has('@scholoom/editor-ui'));
if (!includeService)
  assert(!treeNames.has('@scholoom/editor') && !treeNames.has('@scholoom/platform'));
if (includeUi) {
  run(['exec', 'tsc', '--noEmit']);
  run(['exec', 'vite', 'build']);
}
