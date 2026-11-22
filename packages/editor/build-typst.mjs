import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const platform = process.platform;
if (platform === 'darwin') {
  console.log('scholoom-typst: skipped on macOS; managed execution is unavailable.');
  process.exit(0);
}
if (platform !== 'linux' && platform !== 'win32') {
  throw new Error(`scholoom-typst does not support ${platform}.`);
}

const editor = fileURLToPath(new URL('.', import.meta.url));
const crate = join(editor, 'native', 'typst');
const target = join(crate, 'target');
const name = platform === 'win32' ? 'scholoom-typst.exe' : 'scholoom-typst';
const built = join(target, 'release', name);
const native = join(editor, 'dist', 'native');
const destination = join(native, name);
const licenses = join(native, 'licenses');
const legalFileName = /^(?:license|licence|notice|copying|copyright|unlicense)(?:[._-].*)?$/i;
const skippedDirectories = new Set(['.git', 'node_modules', 'target']);

execFileSync(
  'cargo',
  [
    'build',
    '--release',
    '--locked',
    '--manifest-path',
    join(crate, 'Cargo.toml'),
    '--target-dir',
    target,
  ],
  { cwd: crate, stdio: 'inherit' },
);
const binary = await stat(built);
if (!binary.isFile() || binary.size === 0) {
  throw new Error(`Cargo did not produce ${built}.`);
}

const targetTriple =
  process.env.CARGO_BUILD_TARGET?.trim() ??
  /^host:\s*(.+)$/m.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))?.[1]?.trim();
if (!targetTriple) {
  throw new Error('Could not determine the Rust target triple for the license inventory.');
}

const manifestPath = join(crate, 'Cargo.toml');
const metadata = JSON.parse(
  execFileSync(
    'cargo',
    [
      'metadata',
      '--offline',
      '--locked',
      '--filter-platform',
      targetTriple,
      '--format-version',
      '1',
      '--manifest-path',
      manifestPath,
    ],
    { cwd: crate, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  ),
);

function releasePackages() {
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const selected = new Set();

  function visit(id) {
    if (selected.has(id)) return;
    selected.add(id);
    const node = nodes.get(id);
    if (!node) throw new Error(`Cargo metadata is missing resolve node ${id}.`);
    for (const dependency of node.deps) {
      if (dependency.dep_kinds.some(({ kind }) => kind !== 'dev')) visit(dependency.pkg);
    }
  }

  visit(metadata.resolve.root);
  return [...selected]
    .map((id) => packages.get(id))
    .filter(Boolean)
    .sort((left, right) =>
      `${left.name}@${left.version}`.localeCompare(`${right.name}@${right.version}`),
    );
}

async function packageLicenseFiles(root) {
  const files = [];
  async function visit(directory, prefix, depth) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const absolute = join(directory, entry.name);
      const relativePath = prefix ? join(prefix, entry.name) : entry.name;
      if (entry.isDirectory()) {
        if (depth < 6 && !skippedDirectories.has(entry.name)) {
          await visit(absolute, relativePath, depth + 1);
        }
      } else if (entry.isFile() && legalFileName.test(entry.name)) {
        files.push({ absolute, relativePath });
      }
    }
  }
  await visit(root, '', 0);
  return files;
}

const rootPackage = metadata.packages.find((pkg) => pkg.id === metadata.resolve.root);
if (!rootPackage) throw new Error('Cargo metadata did not identify the scholoom-typst package.');

const inventory = [];
for (const pkg of releasePackages()) {
  inventory.push({
    pkg,
    files: await packageLicenseFiles(dirname(pkg.manifest_path)),
  });
}

const repositoryLicense = fileURLToPath(new URL('../../LICENSE', import.meta.url));

function legalFilesFor(entry) {
  if (entry.pkg.id === rootPackage.id) {
    return [{ absolute: repositoryLicense, relativePath: 'LICENSE' }];
  }
  return entry.files;
}

function markdownCell(value) {
  return value.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

async function writeSourceInventory(directory) {
  await copyFile(join(crate, 'Cargo.lock'), join(directory, 'Cargo.lock'));
  const packages = [];
  for (const entry of inventory) {
    const files = legalFilesFor(entry);
    const packageDirectory = `${entry.pkg.name}@${entry.pkg.version}`;
    const copiedFiles = [];
    for (const file of files) {
      const output = join(directory, 'packages', packageDirectory, file.relativePath);
      await mkdir(dirname(output), { recursive: true });
      await copyFile(file.absolute, output);
      copiedFiles.push(file.relativePath.split(sep).join('/'));
    }
    packages.push({
      id: `${entry.pkg.name}@${entry.pkg.version}`,
      license: entry.pkg.license,
      repository: entry.pkg.repository,
      source: entry.pkg.source,
      files: copiedFiles,
    });
  }

  const rows = packages.map((pkg) => {
    const links = pkg.files
      .map((file) => `[${markdownCell(file)}](packages/${pkg.id}/${file})`)
      .join(', ');
    const source = pkg.repository ?? pkg.source ?? '';
    return `| \`${pkg.id}\` | ${markdownCell(pkg.license ?? '')} | ${links || 'No legal file supplied by the crate'} | ${markdownCell(source)} |`;
  });
  const readme = `# scholoom-typst dependency sources

This directory accompanies the scholoom-typst executable. The package list is generated from
\`cargo metadata --offline --locked --filter-platform ${targetTriple}\`, and \`Cargo.lock\` is
copied from the crate build.

The \`packages/\` tree preserves each crate's own legal files byte for byte. The scholoom-typst
entry points to the project repository license. The \`typst-assets\` NOTICE is included and
contains the notices for the fonts embedded in the compiler.

| Package | Declared license | Original legal files | Source |
| --- | --- | --- | --- |
${rows.join('\n')}
`;
  await writeFile(join(directory, 'SOURCES.md'), readme);
}

const licenseTemporary = `${licenses}.${process.pid}.tmp`;
await rm(licenseTemporary, { recursive: true, force: true });
await mkdir(licenseTemporary, { recursive: true });
try {
  await writeSourceInventory(licenseTemporary);
} catch (error) {
  await rm(licenseTemporary, { recursive: true, force: true });
  throw error;
}

await mkdir(dirname(destination), { recursive: true });
const temporary = `${destination}.${process.pid}.tmp`;
await copyFile(built, temporary);
if (platform !== 'win32') await chmod(temporary, 0o755);
await rm(licenses, { recursive: true, force: true });
await rename(licenseTemporary, licenses);
await rm(destination, { force: true });
await rename(temporary, destination);
console.log(`scholoom-typst: ${relative(editor, destination)}`);
