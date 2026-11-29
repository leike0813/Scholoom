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
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const npmRegistry = 'https://registry.npmjs.org/';

export function packWorkspaceCandidate({
  usage,
  roots,
  sourceUrlVariable,
  versionSuffix = '',
  builtPackages = [],
  release,
  args = process.argv.slice(2),
}) {
  const [destination, ...extra] = args;
  assert(destination && extra.length === 0, usage);
  const output = resolve(destination);
  mkdirSync(output, { recursive: true });
  assert(readdirSync(output).length === 0, 'The candidate output directory must be empty.');

  const { version: workspaceVersion, engines } = readJson(join(root, 'package.json'));
  const version = release?.version ?? workspaceVersion + versionSuffix;
  const sourceInput = release?.sourceUrl ?? (sourceUrlVariable && process.env[sourceUrlVariable]);
  const source = sourceInput ? new URL(sourceInput) : undefined;
  assert(
    !source ||
      (source.protocol === 'https:' &&
        !source.username &&
        !source.password &&
        !source.search &&
        !source.hash),
    'Use an HTTPS URL for the corresponding source, without credentials.',
  );
  const sourceUrl = source?.href;
  const registry = release?.registry ?? npmRegistry;
  if (release) {
    execFileSync('pnpm', [...roots.flatMap((name) => ['--filter', `${name}...`]), 'build'], {
      cwd: root,
      stdio: 'inherit',
    });
  }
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
    const publishConfig = {
      registry,
      access: release && !release.publicPackages.includes(name) ? 'restricted' : 'public',
    };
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
    const useBuilt = release || builtPackages.includes(name);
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
    }
    if (peerDependencies['react-dom']) {
      dependencyNames.add('@types/react-dom');
    }
    for (const dependency of useBuilt ? [] : dependencyNames) {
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
    if (useBuilt)
      cpSync(join(packageSource, 'dist'), join(build, 'dist'), {
        recursive: true,
        filter: (path) =>
          name !== '@scholoom/editor' ||
          !/^(quarto|visual)\.(css|d\.ts|js)(\.map)?$/u.test(basename(path)),
      });
    else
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
    const nativePackage = platform || name === '@scholoom/editor';
    const libc =
      process.platform === 'linux' && ((release && nativePackage) || (platform && versionSuffix))
        ? process.report.getReport().header.glibcVersionRuntime
          ? 'glibc'
          : 'musl'
        : undefined;
    writeFileSync(
      buildManifest,
      JSON.stringify({
        ...published,
        engines,
        ...(nativePackage ? { os: [process.platform], cpu: [process.arch] } : {}),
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
    const npmPack = windows
      ? execFileSync(process.execPath, [npm, ...packArgs], { cwd: build })
      : execFileSync('npm', packArgs, { cwd: build });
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
    if (name === '@scholoom/editor') {
      for (const path of [
        'resources/md-writer.lua',
        'resources/heading-ids.lua',
        'resources/abbreviations',
        'native/scholoom-typst',
        'native/licenses/SOURCES.md',
        'QUARTO-LICENSE',
        'report-program.cjs',
        'report-runtime/LICENSE',
        'report-runtime/local.patch',
        'third-party/ris-writer/README.md',
        'third-party/ris-writer/citation-js.LICENSE',
        'third-party/ris-writer/citation-js/codec.js',
      ])
        assert(files.has(`package/dist/${path}`), `Missing editor asset ${path}`);
      assert.match(
        tar('-tvf', tarball, 'package/dist/native/scholoom-typst'),
        /^-rwx/m,
        'Typst compiler must be executable',
      );
    }
    if (name === '@scholoom/editor-ui') {
      for (const path of [
        'pdf-assets/pdfium.wasm',
        'pdf-assets/NotoSans-Regular.ttf',
        'pdf-assets/LICENSE-PDFium.txt',
        'pdf-assets/LICENSE-fonts-latin.txt',
        'quarto.js',
        'quarto.css',
        'QUARTO-LICENSE',
        'preview-jsx.js',
        'preview-licenses/style-to-js/LICENSE',
        'third-party/markdown-preview/micromark.LICENSE',
        'third-party/markdown-preview/remark-math.LICENSE',
        'third-party/markdown-preview/SOURCES.md',
      ])
        assert(files.has(`package/dist/${path}`), `Missing editor UI asset ${path}`);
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
    if (name === '@scholoom/library' || name === '@scholoom/projects') {
      const migrations = 'package/dist/migrations/';
      const journal = JSON.parse(tar('-xOf', tarball, `${migrations}meta/_journal.json`));
      const expected = journal.entries.map(({ tag }) => `${migrations}${tag}.sql`).sort();
      assert.deepEqual([...files].filter((file) => file.endsWith('.sql')).sort(), expected);
    }
    if (name === '@scholoom/research') {
      for (const path of [
        'package/dist/literature-analysis/skill_graph/product_runtime.py',
        'package/dist/literature-analysis/source/literature-analysis/scripts/analysis_runtime/runtime.py',
        'package/dist/literature-analysis/source/literature-analysis/references/paper_scoring.md',
        'package/dist/literature-analysis/SOURCES.md',
      ])
        assert(files.has(path), `Missing ${name} runtime resource ${path}`);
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
    const integrity = release ? JSON.parse(npmPack)[0].integrity : undefined;
    if (release) assert(integrity?.startsWith('sha512-'));
    candidate[name] = {
      filename,
      dependencies: packed.dependencies,
      ...(release && {
        ...publishConfig,
        integrity,
        ...(packed.os && { os: packed.os, cpu: packed.cpu }),
        ...(packed.libc && { libc: packed.libc }),
      }),
    };
  };

  for (const name of roots) pack(name);
  for (const name of release?.publicPackages ?? []) {
    assert(candidate[name], `Public package is outside the release batch: ${name}`);
  }
  writeFileSync(
    join(output, 'candidate.json'),
    `${JSON.stringify(
      {
        version,
        registry,
        ...(release ? { roots } : { access: 'public' }),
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
