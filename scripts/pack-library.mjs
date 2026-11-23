import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const { version, engines } = readJson(join(root, 'package.json'));
const [destination, ...extra] = process.argv.slice(2);
assert(destination && extra.length === 0, 'Usage: pnpm library:pack <empty output directory>');
const output = resolve(destination);
mkdirSync(output, { recursive: true });
assert(readdirSync(output).length === 0, 'The candidate output directory must be empty.');

const publishConfig = { registry: 'https://registry.npmjs.org/', access: 'public' };
const source = process.env.SCHOOLOOM_LIBRARY_SOURCE_URL
  ? new URL(process.env.SCHOOLOOM_LIBRARY_SOURCE_URL)
  : undefined;
assert(
  !source ||
    (source.protocol === 'https:' &&
      !source.username &&
      !source.password &&
      !source.search &&
      !source.hash),
  'Use a public HTTPS URL for the corresponding source, without credentials.',
);
const sourceUrl = source?.href;

const stage = mkdtempSync(join(tmpdir(), 'scholoom-library-build-'));
cpSync(join(root, 'tsconfig.base.json'), join(stage, 'tsconfig.base.json'));
const candidate = {};
const internal = (name) => name.startsWith('@scholoom/');
const pack = (name) => {
  if (candidate[name]) return;
  const relative = join('packages', name.slice('@scholoom/'.length));
  const source = join(root, relative);
  const build = join(stage, relative);
  const manifest = readJson(join(source, 'package.json'));
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  assert.deepEqual(manifest.files, ['dist']);
  for (const [dependency, range] of Object.entries(manifest.dependencies)) {
    if (!internal(dependency)) continue;
    assert.equal(range, 'workspace:*');
    pack(dependency);
    manifest.dependencies[dependency] = version;
  }

  mkdirSync(build, { recursive: true });
  for (const file of ['src', 'tsconfig.json']) {
    cpSync(join(source, file), join(build, file), { recursive: true });
  }
  const platform = name === '@scholoom/platform';
  if (platform) {
    for (const file of ['native', 'build-process-scope.mjs']) {
      cpSync(join(source, file), join(build, file), { recursive: true });
    }
  }
  for (const dependency of Object.keys({
    ...manifest.dependencies,
    ...manifest.devDependencies,
    '@types/node': true,
  })) {
    const linked = join(build, 'node_modules', dependency);
    mkdirSync(dirname(linked), { recursive: true });
    const target = internal(dependency)
      ? join(stage, 'packages', dependency.slice('@scholoom/'.length))
      : dependency === '@types/node'
        ? join(root, 'node_modules', dependency)
        : join(source, 'node_modules', dependency);
    symlinkSync(realpathSync(target), linked, 'junction');
  }

  const buildManifest = join(build, 'package.json');
  writeFileSync(buildManifest, JSON.stringify(manifest));
  const pnpm = process.platform === 'win32' ? 'pnpm.exe' : 'pnpm';
  execFileSync(pnpm, ['--config.optimisticRepeatInstall=false', 'run', 'build'], {
    cwd: build,
    stdio: 'inherit',
  });
  cpSync(join(root, 'LICENSE'), join(build, 'LICENSE'));
  const { private: _private, devDependencies: _dev, scripts: _scripts, ...published } = manifest;
  writeFileSync(
    buildManifest,
    JSON.stringify({
      ...published,
      engines,
      ...(platform ? { os: [process.platform], cpu: [process.arch] } : {}),
      publishConfig,
    }),
  );
  if (sourceUrl) {
    writeFileSync(
      join(build, 'README.md'),
      `# ${name}\n\n[Corresponding source](<${sourceUrl}>)\n`,
    );
  }
  const filename = `scholoom-${name.slice('@scholoom/'.length)}-${version}.tgz`;
  const tarball = join(output, filename);
  // npm preserves executable modes on platform helpers inside the tarball.
  const npm = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const packArgs = ['pack', '--ignore-scripts', '--pack-destination', output, '--json'];
  if (process.platform === 'win32') {
    execFileSync(process.execPath, [npm, ...packArgs], { cwd: build });
  } else {
    execFileSync('npm', packArgs, { cwd: build });
  }
  const tar = (...args) => execFileSync('tar', args, { encoding: 'utf8' });
  const files = new Set(tar('-tf', tarball).trim().split('\n'));
  const packed = JSON.parse(tar('-xOf', tarball, 'package/package.json'));
  assert.equal(packed.version, version);
  assert.equal(packed.name, name);
  assert.equal(packed.private, undefined);
  assert.deepEqual(packed.publishConfig, publishConfig);
  assert.deepEqual(packed.dependencies, manifest.dependencies);
  assert(files.has('package/LICENSE'));
  if (sourceUrl) {
    assert(tar('-xOf', tarball, 'package/README.md').includes(sourceUrl));
  }
  for (const entry of Object.values(packed.exports)) {
    for (const path of [entry.import, entry.types]) {
      assert(files.has(`package/${path.slice(2)}`), `Missing ${name} export ${path}`);
    }
  }
  if (name === '@scholoom/library') {
    const migrations = 'package/dist/migrations/';
    const journal = JSON.parse(tar('-xOf', tarball, `${migrations}meta/_journal.json`));
    const expected = journal.entries.map(({ tag }) => `${migrations}${tag}.sql`).sort();
    assert.deepEqual([...files].filter((file) => file.endsWith('.sql')).sort(), expected);
  }
  if (platform) {
    const native =
      process.platform === 'win32'
        ? ['process-scope.exe', 'private-resource-tree.exe']
        : ['process-scope'];
    if (process.platform === 'linux' && process.arch === 'x64') {
      native.push('isolated-report-scope', 'isolated-report-gate', 'report-channel');
    }
    const modes = tar('-tvf', tarball).split('\n');
    for (const name of native) {
      const member = `package/dist/${name}`;
      assert(files.has(member), `Missing native helper ${member}`);
      if (process.platform !== 'win32') {
        assert(
          modes.some((line) => line.startsWith('-rwx') && line.endsWith(` ${member}`)),
          `Missing executable mode on ${member}`,
        );
      }
    }
  }
  console.log(`${name}@${version}: ${tarball}`);
  candidate[name] = { filename, dependencies: packed.dependencies };
};

pack('@scholoom/library');
pack('@scholoom/broker');
writeFileSync(
  join(output, 'candidate.json'),
  `${JSON.stringify(
    {
      version,
      ...publishConfig,
      ...(sourceUrl ? { sourceUrl } : {}),
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      packages: candidate,
    },
    null,
    2,
  )}\n`,
);
