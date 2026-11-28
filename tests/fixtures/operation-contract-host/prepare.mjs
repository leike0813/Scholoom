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
const [candidateArgument, consumerArgument, ...extra] = process.argv.slice(2);
assert(
  candidateArgument && consumerArgument && extra.length === 0,
  'Usage: node tests/fixtures/operation-contract-host/prepare.mjs <candidate directory> <empty external directory>',
);
const candidate = resolve(candidateArgument);
const consumer = resolve(consumerArgument);
assert(
  !realpathSync(consumer).startsWith(`${repository}${sep}`),
  'Use an empty directory outside the repository.',
);
assert.equal(readdirSync(consumer).length, 0, 'The external consumer directory must be empty.');

const manifest = JSON.parse(readFileSync(join(candidate, 'candidate.json'), 'utf8'));
assert.equal(manifest.version, '0.1.0-contracts.0');
const packages = ['@scholoom/client', '@scholoom/broker', '@scholoom/protocol'];
for (const name of packages) {
  assert(manifest.packages?.[name], `Missing ${name} from candidate.json.`);
  const { filename } = manifest.packages[name];
  cpSync(join(candidate, filename), join(consumer, filename));
}
for (const file of ['host.mts', 'tsconfig.json']) cpSync(join(fixture, file), join(consumer, file));

const packageJson = JSON.parse(readFileSync(join(fixture, 'package.json'), 'utf8'));
for (const name of packages) packageJson.dependencies[name] = manifest.version;
writeFileSync(join(consumer, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`);
writeFileSync(
  join(consumer, 'pnpm-workspace.yaml'),
  [
    'packages: []',
    'autoInstallPeers: false',
    'overrides:',
    ...packages.map((name) => `  '${name}': file:./${manifest.packages[name].filename}`),
    '',
  ].join('\n'),
);

const run = (command, args, capture = false) =>
  execFileSync(command, args, {
    cwd: consumer,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, CI: '1' },
  });

run('pnpm', ['install', '--ignore-scripts', '--registry=https://registry.npmjs.org/']);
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
assert.deepEqual(
  [...names].filter((name) => name.startsWith('@scholoom/')).sort(),
  [...packages].sort(),
);
for (const name of packages) {
  const installed = join(consumer, 'node_modules', '@scholoom', name.slice('@scholoom/'.length));
  assert(existsSync(installed), `Missing installed ${name}.`);
  assert(
    !realpathSync(installed).startsWith(repository),
    `Installed ${name} must not link back into the repository.`,
  );
}

run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.json']);
run(process.execPath, ['dist/host.mjs', 'evidence.json']);
assert(existsSync(join(consumer, 'evidence.json')), 'The host must write its evidence file.');
writeFileSync(
  join(consumer, 'prepared.json'),
  `${JSON.stringify(
    {
      version: manifest.version,
      packages: Object.fromEntries(
        packages.map((name) => [name, manifest.packages[name].filename]),
      ),
      node: process.version,
    },
    null,
    2,
  )}\n`,
);

console.log(`candidate ${manifest.version}`);
console.log(`consumer  ${consumer}`);
console.log(`lock      ${join(consumer, 'pnpm-lock.yaml')}`);
console.log(`tree      ${join(consumer, 'production-tree.json')}`);
console.log(`evidence  ${join(consumer, 'evidence.json')}`);
