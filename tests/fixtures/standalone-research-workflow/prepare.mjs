import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = dirname(fileURLToPath(import.meta.url));
const repository = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
const [workflowArgument, baseArgument, outputArgument, ...extra] = process.argv.slice(2);
assert(
  workflowArgument && baseArgument && outputArgument && extra.length === 0,
  'Usage: prepare.mjs <workflow candidate> <base candidate> <empty external output root>',
);

const workflowCandidate = realpathSync(resolve(workflowArgument));
const baseCandidate = realpathSync(resolve(baseArgument));
const output = realpathSync(resolve(outputArgument));
const inside = (parent, path) => path === parent || path.startsWith(`${parent}${sep}`);
assert(!inside(repository, output), 'Use an output root outside the repository.');
assert.equal(readdirSync(output).length, 0, 'The external output root must be empty.');

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const workflowManifest = readJson(join(workflowCandidate, 'candidate.json'));
const baseManifest = readJson(join(baseCandidate, 'candidate.json'));
const workflowPackages = [
  '@scholoom/research-workflows',
  '@scholoom/research',
  '@scholoom/projects',
  '@scholoom/library',
  '@scholoom/models',
  '@scholoom/harness',
  '@scholoom/protocol',
  '@scholoom/broker',
  '@scholoom/platform',
];
const baseTarballs = [
  '@scholoom/library',
  '@scholoom/broker',
  '@scholoom/platform',
  '@scholoom/protocol',
];
const basicDependencies = ['@scholoom/library', '@scholoom/broker'];
const workflowDevDependencies = { '@types/node': '24.19.1', typescript: '7.0.2' };

function assertCandidate(manifest, candidate, names) {
  assert(
    typeof manifest.version === 'string' && manifest.version.length > 0,
    'candidate.json must declare its version.',
  );
  for (const name of names) {
    const packed = manifest.packages?.[name];
    assert(packed?.filename, `candidate.json is missing ${name}.`);
    assert(
      existsSync(join(candidate, packed.filename)),
      `The candidate tarball for ${name} is missing.`,
    );
  }
}

assertCandidate(workflowManifest, workflowCandidate, workflowPackages);
assertCandidate(baseManifest, baseCandidate, baseTarballs);
const workflowSources = [
  [join(fixture, 'host.mts'), 'host.mts'],
  [join(fixture, 'workflow-worker.mts'), 'workflow-worker.mts'],
  [join(repository, 'tests', 'model-server.ts'), join('tests', 'model-server.ts')],
  [
    join(repository, 'tests', 'fixtures', 'literature-analysis-model.ts'),
    join('tests', 'fixtures', 'literature-analysis-model.ts'),
  ],
];
for (const [source] of workflowSources) {
  assert(existsSync(source), `Missing workflow source: ${source}`);
}

function run(directory, args, capture = false) {
  return execFileSync('pnpm', args, {
    cwd: directory,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, CI: '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
}

function copyTarballs(candidate, manifest, names, directory) {
  const overrides = {};
  for (const name of names) {
    const { filename } = manifest.packages[name];
    copyFileSync(join(candidate, filename), join(directory, filename));
    overrides[name] = `file:./${filename}`;
  }
  return overrides;
}

function writeHost(directory, name, dependencies, overrides, devDependencies) {
  writeJson(join(directory, 'package.json'), {
    name,
    version: '0.0.0',
    private: true,
    type: 'module',
    packageManager: 'pnpm@11.10.0',
    engines: { node: '>=24 <25' },
    dependencies,
    ...(devDependencies ? { devDependencies } : {}),
  });
  writeFileSync(
    join(directory, 'pnpm-workspace.yaml'),
    [
      'packages: []',
      'autoInstallPeers: false',
      'allowBuilds:',
      "  'better-sqlite3': true",
      'overrides:',
      ...Object.entries(overrides).map(([packageName, value]) => `  '${packageName}': '${value}'`),
      '',
    ].join('\n'),
  );
}

function install(directory) {
  run(directory, ['install']);
  const lockfile = join(directory, 'pnpm-lock.yaml');
  assert(existsSync(lockfile), 'pnpm must write the consumer lock file.');
  const tree = JSON.parse(
    run(directory, ['list', '--prod', '--depth', 'Infinity', '--json'], true),
  );
  const productionTree = join(directory, 'production-tree.json');
  writeJson(productionTree, tree);
  return { lockfile, productionTree, tree };
}

function inspectTree(tree, directory) {
  const names = new Set();
  const visit = (dependencies = {}) => {
    for (const [name, value] of Object.entries(dependencies)) {
      names.add(name);
      if (name.startsWith('@scholoom/') && value?.path) {
        const installed = realpathSync(value.path);
        assert(
          !inside(repository, installed),
          `${name} resolved inside the repository: ${installed}`,
        );
      }
      visit(value?.dependencies);
    }
  };
  for (const project of tree) {
    if (project.path) {
      assert(
        !inside(repository, realpathSync(project.path)),
        `The ${directory} project resolved inside the repository.`,
      );
    }
    visit(project.dependencies);
  }
  return names;
}

function inspectInstalled(directory, versions) {
  const installed = {};
  for (const [name, version] of Object.entries(versions)) {
    const path = join(directory, 'node_modules', name);
    assert(existsSync(path), `Missing installed ${name}.`);
    const resolved = realpathSync(path);
    assert(!inside(repository, resolved), `${name} resolved inside the repository.`);
    const manifest = readJson(join(resolved, 'package.json'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, version, `${name} has the wrong installed version.`);
    installed[name] = resolved;
  }
  return installed;
}

function assertAbsent(names, forbidden, label) {
  for (const name of forbidden) {
    assert(!names.has(name), `The ${label} production tree contains ${name}.`);
  }
}

function versions(manifest, names) {
  return Object.fromEntries(names.map((name) => [name, manifest.version]));
}

const workflowDirectory = join(output, 'workflow');
mkdirSync(workflowDirectory);
for (const [source, relative] of workflowSources) {
  const destination = join(workflowDirectory, relative);
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(source, destination);
}
writeJson(join(workflowDirectory, 'tsconfig.json'), {
  compilerOptions: {
    target: 'ES2023',
    lib: ['ES2023'],
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    types: ['node'],
    strict: true,
    exactOptionalPropertyTypes: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: true,
    rootDir: '.',
    outDir: 'dist',
    declaration: false,
    sourceMap: false,
  },
  include: ['host.mts', 'workflow-worker.mts', 'tests/**/*.ts'],
});
const workflow = versions(workflowManifest, workflowPackages);
const workflowOverrides = copyTarballs(
  workflowCandidate,
  workflowManifest,
  workflowPackages,
  workflowDirectory,
);
writeHost(
  workflowDirectory,
  'scholoom-standalone-research-workflow',
  workflow,
  workflowOverrides,
  workflowDevDependencies,
);
const workflowInstall = install(workflowDirectory);

const basicDirectory = join(output, 'basic');
mkdirSync(basicDirectory);
const basic = versions(baseManifest, basicDependencies);
const basicOverrides = copyTarballs(baseCandidate, baseManifest, baseTarballs, basicDirectory);
writeHost(basicDirectory, 'scholoom-standalone-basic-library', basic, basicOverrides);
const basicInstall = install(basicDirectory);

const workflowNames = inspectTree(workflowInstall.tree, workflowDirectory);
const basicNames = inspectTree(basicInstall.tree, basicDirectory);
for (const name of workflowPackages) {
  assert(workflowNames.has(name), `The workflow production tree misses ${name}.`);
}
for (const name of basicDependencies) {
  assert(basicNames.has(name), `The basic production tree misses ${name}.`);
}
assertAbsent(
  workflowNames,
  ['@scholoom/editor', '@scholoom/editor-ui', '@scholoom/library-mcp', '@scholoom/kernel'],
  'workflow',
);
assertAbsent(
  basicNames,
  [
    '@scholoom/harness',
    '@scholoom/models',
    '@scholoom/research',
    '@scholoom/research-workflows',
    '@scholoom/kernel',
  ],
  'basic',
);
const workflowInstalled = inspectInstalled(workflowDirectory, workflow);
const workflowDevInstalled = inspectInstalled(workflowDirectory, workflowDevDependencies);
const basicInstalled = inspectInstalled(basicDirectory, basic);

const prepared = join(output, 'prepared.json');
writeJson(prepared, {
  node: process.version,
  pnpm: execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim(),
  repository,
  candidates: {
    workflow: { directory: workflowCandidate, version: workflowManifest.version },
    basic: { directory: baseCandidate, version: baseManifest.version },
  },
  workflow: {
    directory: workflowDirectory,
    dependencies: workflow,
    devDependencies: workflowDevDependencies,
    lockfile: workflowInstall.lockfile,
    productionTree: workflowInstall.productionTree,
    installedScholoomPackages: workflowInstalled,
    installedDevDependencies: workflowDevInstalled,
    store: 'default',
    checks: {
      packagePathsOutsideRepository: true,
      absent: [
        '@scholoom/editor',
        '@scholoom/editor-ui',
        '@scholoom/library-mcp',
        '@scholoom/kernel',
      ],
    },
    compilation: {
      command: 'pnpm exec tsc',
      workingDirectory: workflowDirectory,
      config: 'tsconfig.json',
      rootDir: '.',
      outDir: 'dist',
      include: ['host.mts', 'workflow-worker.mts', 'tests/**/*.ts'],
      entrypoint: join(workflowDirectory, 'dist', 'host.mjs'),
      worker: join(workflowDirectory, 'dist', 'workflow-worker.mjs'),
      modelServer: join(workflowDirectory, 'dist', 'tests', 'model-server.js'),
      literatureAnalysisModel: join(
        workflowDirectory,
        'dist',
        'tests',
        'fixtures',
        'literature-analysis-model.js',
      ),
      run: 'env -u NODE_PATH node dist/host.mjs <host arguments>',
    },
  },
  basic: {
    directory: basicDirectory,
    dependencies: basic,
    lockfile: basicInstall.lockfile,
    productionTree: basicInstall.productionTree,
    installedScholoomPackages: basicInstalled,
    store: 'default',
    checks: {
      packagePathsOutsideRepository: true,
      absent: [
        '@scholoom/harness',
        '@scholoom/models',
        '@scholoom/research',
        '@scholoom/research-workflows',
        '@scholoom/kernel',
      ],
    },
  },
});

console.log(
  JSON.stringify({ workflow: workflowDirectory, basic: basicDirectory, prepared }, null, 2),
);
