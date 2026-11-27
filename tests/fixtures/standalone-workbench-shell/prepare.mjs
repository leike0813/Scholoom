import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('.', import.meta.url));
const repository = fileURLToPath(new URL('../../../', import.meta.url));
const [candidateArgument, consumerArgument, ...extra] = process.argv.slice(2);
assert(
  candidateArgument && consumerArgument && extra.length === 0,
  'Usage: node tests/fixtures/standalone-workbench-shell/prepare.mjs <candidate directory> <empty consumer directory>',
);
const candidate = resolve(candidateArgument);
const consumer = resolve(consumerArgument);
const temporary = realpathSync(tmpdir());
const consumerParent = realpathSync(dirname(consumer));
assert(
  consumerParent === temporary || consumerParent.startsWith(`${temporary}${sep}`),
  'Prepare the external consumer below the system temp directory.',
);
assert(!consumer.startsWith(repository), 'The external consumer must stay outside the repository.');

const candidateFile = join(candidate, 'candidate.json');
assert(existsSync(candidateFile), `Missing candidate manifest: ${candidateFile}`);
const manifest = JSON.parse(readFileSync(candidateFile, 'utf8'));
const packed = manifest.packages?.['@scholoom/workbench-shell'];
assert(packed, 'The candidate does not contain @scholoom/workbench-shell.');
const tarball = join(candidate, packed.filename);
assert(existsSync(tarball), `Missing tarball: ${tarball}`);

mkdirSync(consumer, { recursive: true });
assert.equal(readdirSync(consumer).length, 0, 'The external consumer directory must be empty.');
for (const file of ['index.html', 'entry.tsx', 'host.tsx', 'host.css', 'tsconfig.json']) {
  cpSync(join(fixture, file), join(consumer, file));
}
cpSync(tarball, join(consumer, packed.filename));
const consumerManifest = JSON.parse(readFileSync(join(fixture, 'package.json'), 'utf8'));
consumerManifest.dependencies['@scholoom/workbench-shell'] = manifest.version;
writeFileSync(join(consumer, 'package.json'), `${JSON.stringify(consumerManifest, null, 2)}\n`);
writeFileSync(
  join(consumer, 'pnpm-workspace.yaml'),
  `packages: []\noverrides:\n  '@scholoom/workbench-shell': file:./${packed.filename}\n`,
);

const run = (command, args, capture = false) =>
  execFileSync(command, args, {
    cwd: consumer,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, CI: '1' },
  });

run('pnpm', ['install', '--ignore-scripts']);
const tree = JSON.parse(run('pnpm', ['list', '--prod', '--depth', 'Infinity', '--json'], true));
writeFileSync(join(consumer, 'production-tree.json'), `${JSON.stringify(tree, null, 2)}\n`);
assert(existsSync(join(consumer, 'pnpm-lock.yaml')), 'pnpm must write the consumer lock file.');

const names = new Set();
const collect = (dependencies = {}) => {
  for (const [name, value] of Object.entries(dependencies)) {
    names.add(name);
    collect(value.dependencies);
  }
};
for (const project of tree) collect(project.dependencies);
assert.deepEqual([...names].filter((name) => name.startsWith('@scholoom/')).sort(), [
  '@scholoom/workbench-shell',
]);

const installed = join(consumer, 'node_modules', '@scholoom', 'workbench-shell');
assert(
  !realpathSync(installed).startsWith(repository),
  'The installed package must not link back into the repository.',
);
const installedManifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
assert.equal(installedManifest.version, manifest.version);
assert.deepEqual(installedManifest.dependencies ?? {}, {});
for (const file of ['LICENSE', 'dist/index.js', 'dist/index.d.ts', 'dist/styles.css']) {
  assert(existsSync(join(installed, file)), `The installed package is missing ${file}.`);
}
assert(
  !readFileSync(join(consumer, 'package.json'), 'utf8').includes('workspace:'),
  'The external consumer must not use workspace aliases.',
);

run(process.execPath, [join(consumer, 'node_modules', 'typescript', 'bin', 'tsc'), '--noEmit']);
run(process.execPath, [join(consumer, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);
assert(existsSync(join(consumer, 'dist', 'index.html')), 'Vite must produce the production page.');

console.log(`candidate   ${manifest.version}`);
console.log(`tarball     ${tarball}`);
console.log(`consumer    ${consumer}`);
console.log(`lock        ${join(consumer, 'pnpm-lock.yaml')}`);
console.log(`tree        ${join(consumer, 'production-tree.json')}`);
console.log(`frontend    ${join(consumer, 'dist')}`);
