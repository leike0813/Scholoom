import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const publishConfig = { registry: 'https://registry.npmjs.org/', access: 'public' };

export function packWorkspaceCandidate({ usage, roots, sourceUrlVariable, versionSuffix = '' }) {
  const [destination, ...extra] = process.argv.slice(2);
  assert(destination && extra.length === 0, usage);
  const output = resolve(destination);
  mkdirSync(output, { recursive: true });
  assert(readdirSync(output).length === 0, 'The candidate output directory must be empty.');

  const { version: workspaceVersion, engines } = readJson(join(root, 'package.json'));
  const version = workspaceVersion + versionSuffix;
  const source =
    sourceUrlVariable && process.env[sourceUrlVariable]
      ? new URL(process.env[sourceUrlVariable])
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
  const stage = mkdtempSync(join(tmpdir(), 'scholoom-workspace-build-'));
  cpSync(join(root, 'tsconfig.base.json'), join(stage, 'tsconfig.base.json'));
  const candidate = {};
  const internal = (name) => name.startsWith('@scholoom/');
  const pathWithRootTools = [
    join(root, 'node_modules', '.bin'),
    dirname(process.execPath),
    process.env.PATH,
  ]
    .filter(Boolean)
    .join(delimiter);

  const pack = (name) => {
    if (candidate[name]) return;
    const relative = join('packages', name.slice('@scholoom/'.length));
    const packageSource = join(root, relative);
    const build = join(stage, relative);
    const manifest = readJson(join(packageSource, 'package.json'));
    manifest.dependencies ??= {};
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, workspaceVersion);
    manifest.version = version;
    assert.deepEqual(manifest.files, ['dist']);
    assert.equal(typeof manifest.scripts?.build, 'string');
    for (const [dependency, range] of Object.entries(manifest.dependencies)) {
      if (!internal(dependency)) continue;
      assert.equal(range, 'workspace:*');
      pack(dependency);
      manifest.dependencies[dependency] = version;
    }

    mkdirSync(build, { recursive: true });
    for (const file of ['src', 'tsconfig.json']) {
      cpSync(join(packageSource, file), join(build, file), { recursive: true });
    }
    const platform = name === '@scholoom/platform';
    if (platform) {
      for (const file of ['native', 'build-process-scope.mjs']) {
        cpSync(join(packageSource, file), join(build, file), { recursive: true });
      }
    }
    const peerDependencies = manifest.peerDependencies ?? {};
    const dependencyNames = new Set([
      ...Object.keys(manifest.dependencies),
      ...Object.keys(manifest.devDependencies ?? {}),
      ...Object.keys(peerDependencies),
      '@types/node',
    ]);
    if (peerDependencies.react) {
      dependencyNames.add('@types/react');
      dependencyNames.add('@types/react-dom');
    }
    for (const dependency of dependencyNames) {
      const linked = join(build, 'node_modules', dependency);
      mkdirSync(dirname(linked), { recursive: true });
      const packageDependency = join(packageSource, 'node_modules', dependency);
      const target = internal(dependency)
        ? join(stage, 'packages', dependency.slice('@scholoom/'.length))
        : existsSync(packageDependency)
          ? packageDependency
          : dependency in peerDependencies || dependency.startsWith('@types/')
            ? join(root, 'node_modules', dependency)
            : packageDependency;
      assert(existsSync(target), `Missing ${dependency} for ${name}.`);
      symlinkSync(realpathSync(target), linked, 'junction');
    }

    const buildManifest = join(build, 'package.json');
    writeFileSync(buildManifest, JSON.stringify(manifest));
    const windows = process.platform === 'win32';
    execFileSync(
      windows ? (process.env.ComSpec ?? 'cmd.exe') : 'sh',
      windows ? ['/d', '/s', '/c', manifest.scripts.build] : ['-c', manifest.scripts.build],
      {
        cwd: build,
        env: { ...process.env, PATH: pathWithRootTools },
        stdio: 'inherit',
      },
    );
    cpSync(join(root, 'LICENSE'), join(build, 'LICENSE'));
    const { private: _private, devDependencies: _dev, scripts: _scripts, ...published } = manifest;
    const libc =
      platform && versionSuffix && process.platform === 'linux'
        ? process.report.getReport().header.glibcVersionRuntime
          ? 'glibc'
          : 'musl'
        : undefined;
    writeFileSync(
      buildManifest,
      JSON.stringify({
        ...published,
        engines,
        ...(platform ? { os: [process.platform], cpu: [process.arch] } : {}),
        ...(libc ? { libc: [libc] } : {}),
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
    if (windows) {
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
      const paths = typeof entry === 'string' ? [entry] : [entry.import, entry.types];
      for (const path of paths) {
        assert(files.has(`package/${path.slice(2)}`), `Missing ${name} export ${path}`);
      }
    }
    if (name === '@scholoom/harness') {
      for (const path of [
        'package/dist/initialize.sql',
        'package/dist/execution.js',
        'package/dist/execution.d.ts',
        'package/dist/execution-driver.js',
        'package/dist/execution-driver.d.ts',
      ]) {
        assert(files.has(path), `Missing ${name} runtime resource ${path}`);
      }
    }
    if (name === '@scholoom/library') {
      const migrations = 'package/dist/migrations/';
      const journal = JSON.parse(tar('-xOf', tarball, `${migrations}meta/_journal.json`));
      const expected = journal.entries.map(({ tag }) => `${migrations}${tag}.sql`).sort();
      assert.deepEqual([...files].filter((file) => file.endsWith('.sql')).sort(), expected);
    }
    if (platform) {
      const native = windows
        ? ['process-scope.exe', 'private-resource-tree.exe']
        : ['process-scope'];
      if (process.platform === 'linux' && process.arch === 'x64') {
        native.push('isolated-report-scope', 'isolated-report-gate', 'report-channel');
      }
      const modes = tar('-tvf', tarball).split('\n');
      for (const nativeName of native) {
        const member = `package/dist/${nativeName}`;
        assert(files.has(member), `Missing native helper ${member}`);
        if (!windows) {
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

  for (const name of roots) pack(name);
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
}
