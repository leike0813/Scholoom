import { randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, posix } from 'node:path';
import { OperationError } from '@scholoom/protocol/core';
import type { RenderJob } from '@scholoom/protocol/editor';
import type { ProjectMaterial } from '@scholoom/protocol/projects';
import { type snapshot as prepareSnapshot, readMaterial } from './resources.js';
import type { TypstPackages } from './typst-packages.js';

type Package = NonNullable<RenderJob['packages']>[number];
type Compilation = {
  state: 'missing' | 'complete' | 'failed';
  compilerVersion: string;
  inputs: string[];
  packages: Package[];
  missingPaths?: string[];
  missingPackages?: Package[];
  diagnostics: RenderJob['diagnostics'];
};

/** The private compiler can request project bytes, but only editor can authorize and stage them. */
export async function compileTypst(
  job: RenderJob,
  snapshot: Awaited<ReturnType<typeof prepareSnapshot>>,
  workspace: string,
  material: (projectId: string, path: string) => Promise<ProjectMaterial>,
  packages: TypstPackages,
  run: (remainingMs: number) => Promise<unknown>,
  signal: AbortSignal,
) {
  const root = join(workspace, 'input');
  const compiler = join(workspace, 'compiler');
  const inputs = join(compiler, 'input');
  const output = join(compiler, 'output');
  const native = /\.typ$/i.test(job.path);
  // Preserve relative paths without allowing an intermediate to shadow a manuscript.
  const entry = native
    ? job.path
    : posix.join(posix.dirname(job.path), `scholoom-${randomUUID()}.typ`);
  const entryFile = join(inputs, entry);
  await mkdir(dirname(entryFile), { recursive: true });
  await mkdir(output, { recursive: true });
  await mkdir(join(compiler, 'packages'), { recursive: true });
  const source = join(root, native ? job.path : job.path.replace(/\.[^.]+$/, '.typ'));
  if ((await stat(source)).size > 8388608)
    throw new OperationError('tooLarge', 'Typst 中间稿超过 8 MiB。');
  await cp(source, entryFile);
  if (snapshot.assets)
    await cp(snapshot.assets, join(inputs, basename(snapshot.assets)), { recursive: true });

  const staged = new Set([entry]);
  const approved = new Map<string, Package>();
  const deadline = Date.now() + 180000;
  let bytes = snapshot.bytes;
  for (;;) {
    signal.throwIfAborted();
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new OperationError('unavailable', 'Typst 编译超时。');
    await writeFile(
      join(compiler, 'typst-request.json'),
      JSON.stringify({
        entry,
        date: job.createdAt.slice(0, 10),
        packages: [...approved.values()],
      }),
    );
    const receipt = join(compiler, 'typst-result.json');
    await rm(receipt, { force: true });
    await run(remaining);
    if ((await stat(receipt)).size > 262144)
      throw new OperationError('tooLarge', 'Typst 回执超限。');
    const result: Compilation = JSON.parse(await readFile(receipt, 'utf8'));
    job.compilerVersion = result.compilerVersion;
    job.packages = result.packages;
    if (result.state !== 'missing') {
      job.diagnostics.push(
        ...result.diagnostics.map((d) =>
          !native && d.path === entry ? { ...d, path: 'Quarto 生成的 Typst 中间稿' } : d,
        ),
      );
      if (result.state !== 'complete')
        throw new OperationError('invalidRequest', 'Typst 排版失败。');
      return join(compiler, 'output');
    }
    let progress = false;
    for (const pkg of result.missingPackages ?? []) {
      if (!/^[a-z][a-z0-9-]{0,63}$/.test(pkg.name) || !/^\d+\.\d+\.\d+$/.test(pkg.version))
        throw new OperationError('invalidRequest', 'Typst 包身份无效。');
      const key = `${pkg.name}/${pkg.version}`;
      if (approved.has(key)) continue;
      if (approved.size >= 32)
        throw new OperationError('resourceLimit', 'Typst 包依赖超过 32 个。');
      const target = join(compiler, 'packages', key);
      if (await packages.stage(pkg.name, pkg.version, target)) {
        approved.set(key, pkg);
        progress = true;
      } else {
        job.missingPackages ??= [];
        job.missingPackages.push(pkg);
      }
    }
    if (job.missingPackages?.length)
      throw new OperationError('notFound', '请获取缺少的 Typst 包后重试。');
    for (const path of result.missingPaths ?? []) {
      if (
        !path ||
        path.includes('\\') ||
        path.includes(':') ||
        posix.isAbsolute(path) ||
        posix.normalize(path) !== path ||
        path.split('/').some((part) => part === '.' || part === '..' || !part)
      )
        throw new OperationError('permissionDenied', 'Typst 资源超出项目范围。');
      if (staged.has(path)) continue;
      const dependency = snapshot.dependencies.find((item) => item.path === path);
      if (!dependency && snapshot.dependencies.length >= 100)
        throw new OperationError('resourceLimit', '排版依赖超过 100 项。');
      const original = await material(job.projectId, path).catch((error: unknown) => {
        if (error instanceof OperationError && error.code === 'notFound')
          throw new OperationError('notFound', `Typst 找不到项目文件 ${path}。`);
        throw error;
      });
      if (dependency && original.basis !== dependency.basis)
        throw new OperationError('contentChanged', '排版资源已变化。');
      const data = await readMaterial(original);
      if (!dependency) {
        bytes += data.byteLength;
        if (bytes > 33554432) throw new OperationError('resourceLimit', '排版依赖超过 32 MiB。');
        snapshot.dependencies.push({ path, basis: original.basis });
      }
      await mkdir(dirname(join(inputs, path)), { recursive: true });
      await writeFile(join(inputs, path), data, { flag: 'wx', mode: 0o600 });
      staged.add(path);
      progress = true;
    }
    if (!progress) throw new OperationError('invalidRequest', 'Typst 依赖无法解析。');
  }
}
