import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = dirname(fileURLToPath(import.meta.url));
const repository = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
const [candidateArgument, consumerArgument, kind = 'combined'] = process.argv.slice(2);
assert(
  candidateArgument && consumerArgument && ['ui', 'combined', 'integration'].includes(kind),
  'Usage: prepare.mjs <candidate directory> <empty external directory> [ui|combined|integration]',
);
const candidate = resolve(candidateArgument);
const consumer = resolve(consumerArgument);
assert(
  !realpathSync(consumer).startsWith(`${repository}${sep}`),
  'Use an external consumer directory.',
);
assert.equal(readdirSync(consumer).length, 0, 'The external consumer directory must be empty.');
const manifest = JSON.parse(readFileSync(join(candidate, 'candidate.json'), 'utf8'));
const integration = kind === 'integration';
assert(
  ['0.1.0-library-ui.0', '0.1.0-library-editor.0'].includes(manifest.version) &&
    (!integration || manifest.version === '0.1.0-library-editor.0'),
  'Expected a library UI or library/editor candidate.',
);
const required = [
  '@scholoom/library-ui',
  '@scholoom/library',
  '@scholoom/broker',
  '@scholoom/protocol',
  '@scholoom/platform',
  ...(integration ? ['@scholoom/editor', '@scholoom/editor-ui'] : []),
];
for (const name of required)
  assert(manifest.packages?.[name], `Missing ${name} from candidate.json.`);

const uiOnly = kind === 'ui';
const selected = uiOnly ? ['@scholoom/library-ui', '@scholoom/protocol'] : required;
const overrides = {};
for (const name of selected) {
  const file = manifest.packages[name].filename;
  cpSync(join(candidate, file), join(consumer, file));
  overrides[name] = `file:./${file}`;
}
const files = [
  'index.html',
  'entry.tsx',
  'host.tsx',
  'host.css',
  'README.md',
  'tsconfig.json',
  'vite.config.ts',
  ...(uiOnly ? [] : ['server.mjs', 'host.mjs', 'electron.cjs', 'preload.cjs']),
];
for (const file of files) cpSync(join(fixture, file), join(consumer, file));
if (integration) {
  cpSync(join(fixture, 'integration-entry.tsx'), join(consumer, 'entry.tsx'));
  cpSync(join(fixture, 'integration-host.mjs'), join(consumer, 'integration-host.mjs'));
  cpSync(
    join(fixture, '../standalone-editor-consumption/disk-project.mjs'),
    join(consumer, 'disk-project.mjs'),
  );
}
const base = JSON.parse(readFileSync(join(fixture, 'package.json'), 'utf8'));
base.dependencies = {
  '@scholoom/library-ui': manifest.version,
  ...(uiOnly
    ? {}
    : {
        '@scholoom/library': manifest.version,
        '@scholoom/broker': manifest.version,
        '@scholoom/platform': manifest.version,
      }),
  '@scholoom/protocol': manifest.version,
  ...(integration
    ? { '@scholoom/editor': manifest.version, '@scholoom/editor-ui': manifest.version }
    : {}),
  react: '19.3.0',
  'react-dom': '19.3.0',
};
writeFileSync(join(consumer, 'package.json'), `${JSON.stringify(base, null, 2)}\n`);
writeFileSync(
  join(consumer, 'pnpm-workspace.yaml'),
  [
    'packages: []',
    'autoInstallPeers: false',
    ...(uiOnly ? [] : ['allowBuilds:', '  better-sqlite3: true', '  esbuild: true']),
    'overrides:',
    ...Object.entries(overrides).map(([name, value]) => `  '${name}': ${value}`),
    '',
  ].join('\n'),
);
const run = (args, capture = false, env = {}) =>
  execFileSync('pnpm', args, {
    cwd: consumer,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, CI: '1', ...env },
  });
// Combined hosting installs Playwright only for driving the externally installed Electron.
// It does not download another Electron copy or browser bundle.
if (uiOnly) run(['install', '--ignore-scripts']);
else
  run(['install'], false, {
    ELECTRON_SKIP_BINARY_DOWNLOAD: '1',
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
  });
const tree = JSON.parse(run(['list', '--prod', '--depth', 'Infinity', '--json'], true));
writeFileSync(join(consumer, 'production-tree.json'), `${JSON.stringify(tree, null, 2)}\n`);
const names = new Set();
const collect = (dependencies = {}) => {
  for (const [name, value] of Object.entries(dependencies)) {
    names.add(name);
    collect(value.dependencies);
  }
};
for (const project of tree) collect(project.dependencies);
for (const forbidden of [
  '@scholoom/desktop',
  '@scholoom/workbench-shell',
  '@scholoom/harness',
  '@scholoom/models',
  ...(!integration ? ['@scholoom/editor', '@scholoom/editor-ui'] : []),
])
  assert(!names.has(forbidden), `Unexpected ${forbidden} in production tree.`);
if (uiOnly) {
  for (const name of ['@scholoom/library', '@scholoom/broker', 'better-sqlite3'])
    assert(!names.has(name), `UI-only tree contains ${name}.`);
} else {
  assert(
    names.has('@scholoom/library') && names.has('@scholoom/broker') && names.has('better-sqlite3'),
  );
}
const installedUi = join(consumer, 'node_modules', '@scholoom', 'library-ui');
for (const file of ['dist/index.js', 'dist/index.d.ts', 'dist/styles.css', 'LICENSE'])
  assert(existsSync(join(installedUi, file)), `Installed library-ui misses ${file}.`);
assert(
  !existsSync(join(consumer, 'node_modules', '@scholoom', 'library-ui', 'src')),
  'The installed UI must contain built output only.',
);
run(['exec', 'tsc', '--noEmit']);
run(['exec', 'vite', 'build']);
writeFileSync(
  join(consumer, 'prepared.json'),
  `${JSON.stringify(
    {
      version: manifest.version,
      kind,
      packages: Object.fromEntries(
        selected.map((name) => [name, manifest.packages[name].filename]),
      ),
      node: process.version,
    },
    null,
    2,
  )}\n`,
);
console.log(JSON.stringify({ consumer, kind, version: manifest.version }, null, 2));
