import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = dirname(fileURLToPath(import.meta.url));
const repository = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
const [baseArgument, combinedArgument, baseDirectoryArgument, combinedDirectoryArgument, ...extra] =
  process.argv.slice(2);
assert(
  baseArgument &&
    combinedArgument &&
    baseDirectoryArgument &&
    combinedDirectoryArgument &&
    !extra.length,
  'Usage: prepare.mjs <base candidate> <combined candidate> <empty base directory> <empty combined directory>',
);

const baseCandidate = resolve(baseArgument);
const combinedCandidate = resolve(combinedArgument);
const baseDirectory = realpathSync(baseDirectoryArgument);
const combinedDirectory = realpathSync(combinedDirectoryArgument);
assert.notEqual(baseDirectory, combinedDirectory, 'Use two separate installation directories.');
for (const directory of [baseDirectory, combinedDirectory]) {
  assert(
    directory !== repository && !directory.startsWith(`${repository}${sep}`),
    'Use an external installation directory.',
  );
  assert.equal(
    readdirSync(directory).length,
    0,
    'The external installation directory must be empty.',
  );
}

const baseManifest = JSON.parse(readFileSync(join(baseCandidate, 'candidate.json'), 'utf8'));
const combinedManifest = JSON.parse(
  readFileSync(join(combinedCandidate, 'candidate.json'), 'utf8'),
);
assert(baseManifest.version);
assert.equal(
  combinedManifest.version,
  baseManifest.version,
  'The candidates must use the same version.',
);
const basePackages = [
  '@scholoom/library',
  '@scholoom/broker',
  '@scholoom/platform',
  '@scholoom/protocol',
];
for (const name of basePackages) {
  assert(baseManifest.packages?.[name], `Missing ${name} from the base candidate.`);
  assert(combinedManifest.packages?.[name], `Missing ${name} from the combined candidate.`);
}
assert(
  combinedManifest.packages?.['@scholoom/library-mcp'],
  'Missing @scholoom/library-mcp from the combined candidate.',
);
assert(
  !baseManifest.packages?.['@scholoom/library-mcp'],
  'The base candidate must not contain the MCP adapter.',
);

function instantiate(kind, candidate, manifest, directory) {
  for (const file of kind === 'base' ? ['smoke.mjs'] : ['smoke.mjs', 'https.mjs', 'product.mjs'])
    cpSync(join(fixture, file), join(directory, file));
  const dependencies = Object.fromEntries(
    ['@scholoom/broker', '@scholoom/library'].map((name) => [name, manifest.version]),
  );
  if (kind === 'combined') {
    dependencies['@scholoom/library-mcp'] = manifest.version;
    const sdk =
      manifest.packages['@scholoom/library-mcp'].dependencies['@modelcontextprotocol/sdk'];
    assert(sdk);
    dependencies['@modelcontextprotocol/sdk'] = sdk;
  }
  const packageManifest = JSON.parse(readFileSync(join(fixture, 'package.json'), 'utf8'));
  packageManifest.dependencies = dependencies;
  writeFileSync(join(directory, 'package.json'), `${JSON.stringify(packageManifest, null, 2)}\n`);
  const overrides = {};
  const selected = [...basePackages, ...(kind === 'combined' ? ['@scholoom/library-mcp'] : [])];
  for (const name of selected) {
    const file = manifest.packages[name].filename;
    cpSync(join(candidate, file), join(directory, file));
    overrides[name] = `file:./${file}`;
  }
  writeFileSync(
    join(directory, 'pnpm-workspace.yaml'),
    [
      'packages: []',
      'allowBuilds:',
      '  better-sqlite3: true',
      'overrides:',
      ...Object.entries(overrides).map(([name, value]) => `  '${name}': ${value}`),
      '',
    ].join('\n'),
  );
  return dependencies;
}

const base = instantiate('base', baseCandidate, baseManifest, baseDirectory);
const combined = instantiate('combined', combinedCandidate, combinedManifest, combinedDirectory);

function run(directory, args, capture = false) {
  return execFileSync('pnpm', args, {
    cwd: directory,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, CI: '1' },
  });
}

const checks = {};
for (const [kind, directory] of [
  ['base', baseDirectory],
  ['combined', combinedDirectory],
]) {
  const store = join(directory, 'store');
  run(directory, ['install', '--store-dir', store]);
  const tree = JSON.parse(
    run(directory, ['list', '--prod', '--depth', 'Infinity', '--json'], true),
  );
  writeFileSync(
    join(directory, `${kind}-production-tree.json`),
    `${JSON.stringify(tree, null, 2)}\n`,
  );
  const names = new Set();
  const collect = (dependencies = {}) => {
    for (const [name, value] of Object.entries(dependencies)) {
      names.add(name);
      if (value.path) assert(realpathSync(value.path).startsWith(`${directory}${sep}`));
      collect(value.dependencies);
    }
  };
  for (const project of tree) collect(project.dependencies);
  for (const forbidden of [
    '@scholoom/desktop',
    '@scholoom/workbench-shell',
    '@scholoom/harness',
    '@scholoom/models',
  ])
    assert(!names.has(forbidden), `Unexpected ${forbidden} in the ${kind} production tree.`);
  if (kind === 'base') {
    assert(!names.has('@scholoom/library-mcp'), 'The base tree contains @scholoom/library-mcp.');
    assert(!names.has('@modelcontextprotocol/sdk'), 'The base tree contains the MCP SDK.');
  } else {
    assert(names.has('@scholoom/library-mcp'), 'The combined tree misses the MCP adapter.');
    assert(names.has('@modelcontextprotocol/sdk'), 'The combined tree misses the MCP SDK.');
  }
  checks[kind] = { directory, dependencies: kind === 'base' ? base : combined };
}

writeFileSync(
  join(combinedDirectory, 'prepared.json'),
  `${JSON.stringify(
    {
      base: { ...checks.base, packages: basePackages },
      combined: {
        ...checks.combined,
        packages: [...basePackages, '@scholoom/library-mcp'],
      },
      version: baseManifest.version,
      node: process.version,
    },
    null,
    2,
  )}\n`,
);
console.log(JSON.stringify({ base: baseDirectory, combined: combinedDirectory }, null, 2));
