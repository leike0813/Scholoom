import { constants, type Dirent, type Stats } from 'node:fs';
import {
  type FileHandle,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  rename,
  rm,
  rmdir,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { gunzip } from 'node:zlib';
import { OperationError } from '@scholoom/protocol/core';

const ARCHIVE_URL = 'https://packages.typst.org/preview/';
const COMPRESSED_LIMIT = 8 * 1024 * 1024;
const EXPANDED_LIMIT = 32 * 1024 * 1024;
const FILE_LIMIT = 8 * 1024 * 1024;
const MANIFEST_LIMIT = 256 * 1024;
const ENTRY_LIMIT = 2048;
const DEPTH_LIMIT = 32;
const BLOCK_SIZE = 512;
const PACKAGE_NAME = /^[a-z][a-z0-9-]{0,63}$/;
const PACKAGE_VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
const WINDOWS_INVALID = /[<>:"|?*]/;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });

type Identity = { name: string; version: string };
type PackageTree = { files: Map<string, Buffer>; directories: Set<string> };
type ErrorCode = ConstructorParameters<typeof OperationError>[0];

const queues = new Map<string, Promise<void>>();

function fail(code: ErrorCode, message: string): never {
  throw new OperationError(code, message);
}

function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function validateIdentity(name: string, version: string): Identity {
  if (!PACKAGE_NAME.test(name) || !PACKAGE_VERSION.test(version))
    fail('invalidRequest', 'Typst 包身份无效。');
  return { name, version };
}

function packagePath(value: string, directory: boolean, code: ErrorCode): string | undefined {
  let path = value;
  while (path.startsWith('./')) path = path.slice(2);
  if (path === '' || path === '.') {
    if (directory) return undefined;
    fail(code, 'Typst 包包含无效路径。');
  }
  if (path.endsWith('/')) {
    if (!directory) fail(code, 'Typst 包包含无效路径。');
    path = path.slice(0, -1);
  }
  if (
    !path ||
    path.length > 4096 ||
    path.startsWith('/') ||
    /^[a-zA-Z]:/.test(path) ||
    path.includes('\\') ||
    hasControlCharacter(path)
  )
    fail(code, 'Typst 包包含特殊路径。');
  const parts = path.split('/');
  if (parts.length > DEPTH_LIMIT) fail(code, 'Typst 包目录层级超过限制。');
  for (const part of parts) {
    if (
      !part ||
      part === '.' ||
      part === '..' ||
      Buffer.byteLength(part, 'utf8') > 255 ||
      WINDOWS_INVALID.test(part) ||
      WINDOWS_RESERVED.test(part) ||
      /[. ]$/.test(part)
    )
      fail(code, 'Typst 包包含特殊路径。');
  }
  return path;
}

function decodeUtf8(value: Uint8Array, code: ErrorCode): string {
  try {
    return utf8.decode(value);
  } catch {
    return fail(code, 'Typst 包文件名或清单不是有效 UTF-8。');
  }
}

function addEntry(
  tree: PackageTree,
  seen: Map<string, { path: string; directory: boolean }>,
  path: string,
  directory: boolean,
) {
  const prior = seen.get(path.toLowerCase());
  if (prior && (prior.path !== path || !prior.directory || !directory))
    fail('invalidRequest', 'Typst 包包含重复或大小写冲突的路径。');
  if (!prior) seen.set(path.toLowerCase(), { path, directory });
  const parts = path.split('/');
  for (let index = 1; index < parts.length; index++) {
    const parent = parts.slice(0, index).join('/');
    const known = seen.get(parent.toLowerCase());
    if (known && (!known.directory || known.path !== parent))
      fail('invalidRequest', 'Typst 包文件与目录路径冲突。');
    if (!known) {
      seen.set(parent.toLowerCase(), { path: parent, directory: true });
      tree.directories.add(parent);
    }
  }
  if (directory) tree.directories.add(path);
  else tree.files.set(path, Buffer.alloc(0));
}

function tarString(header: Buffer, start: number, end: number): string {
  const nul = header.indexOf(0, start);
  const finish = nul < 0 || nul > end ? end : nul;
  return decodeUtf8(header.subarray(start, finish), 'invalidRequest');
}

function tarOctal(header: Buffer, start: number, end: number, label: string): number {
  const raw = header.subarray(start, end).toString('ascii').replaceAll('\0', ' ').trim();
  if (!raw || !/^[0-7]+$/.test(raw)) fail('invalidRequest', `Typst 包 tar 的 ${label} 无效。`);
  const value = Number.parseInt(raw, 8);
  if (!Number.isSafeInteger(value)) fail('invalidRequest', `Typst 包 tar 的 ${label} 超出范围。`);
  return value;
}

function zeroBlock(value: Buffer, offset: number): boolean {
  for (let index = 0; index < BLOCK_SIZE; index++) if (value[offset + index] !== 0) return false;
  return true;
}

/** Decodes the small POSIX ustar subset used by the Typst preview registry. */
function parseTar(value: Buffer): PackageTree {
  const tree: PackageTree = { files: new Map(), directories: new Set() };
  const seen = new Map<string, { path: string; directory: boolean }>();
  let offset = 0;
  let entries = 0;
  let bytes = 0;
  for (;;) {
    if (value.length - offset < BLOCK_SIZE) fail('invalidRequest', 'Typst 包 tar 结尾不完整。');
    if (zeroBlock(value, offset)) {
      if (value.length - offset < BLOCK_SIZE * 2 || !zeroBlock(value, offset + BLOCK_SIZE))
        fail('invalidRequest', 'Typst 包 tar 缺少结束块。');
      for (let index = offset + BLOCK_SIZE * 2; index < value.length; index++)
        if (value[index] !== 0) fail('invalidRequest', 'Typst 包 tar 在结束块后仍有数据。');
      return tree;
    }
    const header = value.subarray(offset, offset + BLOCK_SIZE);
    let checksum = 0;
    for (let index = 0; index < BLOCK_SIZE; index++)
      checksum += index >= 148 && index < 156 ? 32 : (header[index] ?? 0);
    if (tarOctal(header, 148, 156, 'checksum') !== checksum)
      fail('invalidRequest', 'Typst 包 tar 校验和无效。');
    const magic = header.subarray(257, 263).toString('latin1');
    if (magic !== 'ustar\0' && !magic.startsWith('ustar '))
      fail('invalidRequest', 'Typst 包不是 POSIX ustar 归档。');
    const type = header[156] ?? 0;
    const directory = type === 0x35;
    if (type !== 0 && type !== 0x30 && !directory)
      fail('permissionDenied', 'Typst 包包含链接或其他特殊条目。');
    const size = tarOctal(header, 124, 136, 'size');
    if (size > FILE_LIMIT) fail('tooLarge', 'Typst 包单个文件超过限制。');
    if (directory && size !== 0) fail('invalidRequest', 'Typst 包目录条目包含数据。');
    const prefix = magic === 'ustar\0' ? tarString(header, 345, 500) : '';
    const name = tarString(header, 0, 100);
    const path = packagePath(prefix ? `${prefix}/${name}` : name, directory, 'permissionDenied');
    if (path) {
      entries++;
      if (entries > ENTRY_LIMIT) fail('tooLarge', 'Typst 包条目超过限制。');
      addEntry(tree, seen, path, directory);
      if (!directory) {
        const start = offset + BLOCK_SIZE;
        const end = start + size;
        if (end > value.length) fail('invalidRequest', 'Typst 包 tar 文件数据不完整。');
        bytes += size;
        if (bytes > EXPANDED_LIMIT) fail('tooLarge', 'Typst 包解压后超过限制。');
        tree.files.set(path, value.subarray(start, end));
      }
    }
    offset += BLOCK_SIZE + size + ((BLOCK_SIZE - (size % BLOCK_SIZE)) % BLOCK_SIZE);
    if (offset > value.length) fail('invalidRequest', 'Typst 包 tar 文件数据不完整。');
  }
}

function manifestIdentity(manifest: Buffer, expected: Identity, code: ErrorCode): string {
  if (manifest.byteLength > MANIFEST_LIMIT) fail(code, 'Typst 包清单超过限制。');
  const found: Partial<Identity & { entrypoint: string }> = {};
  let inPackage = false;
  let packageSeen = false;
  for (const raw of decodeUtf8(manifest, code).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      const table = /^\[([^\]]+)\](?:\s*#.*)?$/.exec(line)?.[1]?.trim();
      if (table === 'package') {
        if (packageSeen) fail(code, 'Typst 包清单重复声明 package。');
        packageSeen = true;
        inPackage = true;
      } else inPackage = false;
      continue;
    }
    if (!inPackage) continue;
    const match =
      /^(name|version|entrypoint)\s*=\s*(?:"([^"\\\r\n]*)"|'([^'\r\n]*)')\s*(?:#.*)?$/.exec(line);
    if (!match) {
      if (/^(name|version|entrypoint)\s*=/.test(line))
        fail(code, 'Typst 包清单身份不是简单字符串。');
      continue;
    }
    const key = match[1] as keyof (Identity & { entrypoint: string });
    if (found[key] !== undefined) fail(code, `Typst 包清单重复声明 ${key}。`);
    found[key] = match[2] ?? match[3] ?? '';
  }
  if (!packageSeen || !found.name || !found.version || !found.entrypoint)
    fail(code, 'Typst 包清单缺少 package 身份或入口。');
  if (found.name !== expected.name || found.version !== expected.version)
    fail(code, 'Typst 包清单身份与请求不符。');
  const entrypoint = packagePath(found.entrypoint, false, code);
  if (!entrypoint) fail(code, 'Typst 包清单入口无效。');
  return entrypoint;
}

async function unpack(value: Buffer, expected: Identity): Promise<PackageTree> {
  if (value.byteLength < 2 || value[0] !== 0x1f || value[1] !== 0x8b)
    fail('invalidRequest', 'Typst 包不是 gzip 归档。');
  let expanded: Buffer;
  try {
    expanded = await new Promise<Buffer>((resolveValue, reject) => {
      gunzip(value, { maxOutputLength: EXPANDED_LIMIT }, (error, output) => {
        if (error) reject(error);
        else resolveValue(output);
      });
    });
  } catch (error) {
    if (errorCode(error) === 'ERR_BUFFER_TOO_LARGE') fail('tooLarge', 'Typst 包解压后超过限制。');
    fail('invalidRequest', 'Typst 包 gzip 数据无效。');
  }
  const tree = parseTar(expanded);
  const manifest = tree.files.get('typst.toml');
  if (!manifest) fail('invalidRequest', 'Typst 包缺少 typst.toml。');
  const entrypoint = manifestIdentity(manifest, expected, 'invalidRequest');
  if (!tree.files.has(entrypoint)) fail('invalidRequest', 'Typst 包清单入口文件不存在。');
  return tree;
}

async function readLimited(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): Promise<Buffer> {
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > COMPRESSED_LIMIT) fail('tooLarge', 'Typst 包压缩数据超过限制。');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function download(name: string, version: string, signal?: AbortSignal): Promise<Buffer> {
  const url = `${ARCHIVE_URL}${name}-${version}.tar.gz`;
  let response: Response;
  try {
    const init: RequestInit = { redirect: 'error' };
    if (signal) init.signal = signal;
    response = await fetch(url, init);
  } catch {
    if (signal?.aborted) throw signal.reason;
    fail('unavailable', `无法获取 Typst 包：${name} ${version}。`);
  }
  if (signal?.aborted) throw signal.reason;
  if (
    response.status !== 200 ||
    response.redirected ||
    (response.url !== '' && response.url !== url)
  )
    fail('unavailable', 'Typst 包下载没有返回直接成功响应。');
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (contentType !== 'application/gzip')
    fail('unavailable', 'Typst 包下载类型不是 application/gzip。');
  const length = response.headers.get('content-length');
  if (length !== null) {
    if (!/^\d+$/.test(length)) fail('unavailable', 'Typst 包下载长度无效。');
    if (Number(length) > COMPRESSED_LIMIT) fail('tooLarge', 'Typst 包压缩数据超过限制。');
  }
  if (!response.body) fail('unavailable', 'Typst 包下载响应为空。');
  try {
    const value = await readLimited(response.body, signal);
    if (signal?.aborted) throw signal.reason;
    return value;
  } catch (error) {
    if (error instanceof OperationError) throw error;
    if (signal?.aborted) throw signal.reason;
    fail('unavailable', 'Typst 包下载中断。');
  }
}

async function ensureDirectory(path: string, code: ErrorCode): Promise<void> {
  try {
    let metadata: Stats;
    try {
      metadata = await lstat(path);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error;
      await mkdir(path, { recursive: true, mode: 0o700 });
      metadata = await lstat(path);
    }
    if (!metadata.isDirectory() || metadata.isSymbolicLink())
      fail(code, 'Typst 包缓存目录不是普通目录。');
  } catch (error) {
    if (error instanceof OperationError) throw error;
    fail(code, 'Typst 包缓存目录不可访问。');
  }
}

async function cacheParent(directory: string, name: string): Promise<string | undefined> {
  for (const path of [directory, join(directory, name)]) {
    let metadata: Stats;
    try {
      metadata = await lstat(path);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return undefined;
      fail('contentChanged', 'Typst 包缓存父目录不可访问。');
    }
    if (!metadata.isDirectory() || metadata.isSymbolicLink())
      fail('contentChanged', 'Typst 包缓存父目录不是普通目录。');
  }
  return join(directory, name);
}

async function readFile(path: string, limit: number, code: ErrorCode): Promise<Buffer> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const metadata = await handle.stat();
    if (!metadata.isFile() || metadata.nlink !== 1 || metadata.size > limit)
      fail(code, 'Typst 包缓存文件类型或大小无效。');
    const value = await handle.readFile();
    if (value.byteLength !== metadata.size) fail(code, 'Typst 包缓存文件在读取时发生变化。');
    return value;
  } catch (error) {
    if (error instanceof OperationError) throw error;
    return fail(code, 'Typst 包缓存文件不可访问。');
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function readCache(root: string, expected: Identity): Promise<PackageTree | undefined> {
  let metadata: Stats;
  try {
    metadata = await lstat(root);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    fail('contentChanged', 'Typst 包缓存不可访问。');
  }
  if (!metadata.isDirectory() || metadata.isSymbolicLink())
    fail('contentChanged', 'Typst 包缓存不是普通目录。');
  const tree: PackageTree = { files: new Map(), directories: new Set() };
  const seen = new Map<string, { path: string; directory: boolean }>();
  const pending = [{ absolute: root, relative: '' }];
  let entries = 0;
  let bytes = 0;
  while (pending.length) {
    const current = pending.pop();
    if (!current) break;
    let children: Dirent<string>[];
    try {
      children = await readdir(current.absolute, { withFileTypes: true, encoding: 'utf8' });
    } catch {
      fail('contentChanged', 'Typst 包缓存目录不可读取。');
    }
    entries += children.length;
    if (entries > ENTRY_LIMIT) fail('contentChanged', 'Typst 包缓存条目超过限制。');
    for (const entry of children) {
      const relativePath = current.relative ? `${current.relative}/${entry.name}` : entry.name;
      const absolute = join(current.absolute, entry.name);
      if (entry.isSymbolicLink()) fail('contentChanged', 'Typst 包缓存包含链接。');
      if (entry.isDirectory()) {
        const safe = packagePath(relativePath, true, 'contentChanged');
        if (!safe) continue;
        addEntry(tree, seen, safe, true);
        pending.push({ absolute, relative: safe });
      } else if (entry.isFile()) {
        const safe = packagePath(relativePath, false, 'contentChanged');
        if (!safe) fail('contentChanged', 'Typst 包缓存包含无效路径。');
        const value = await readFile(absolute, FILE_LIMIT, 'contentChanged');
        bytes += value.byteLength;
        if (bytes > EXPANDED_LIMIT) fail('contentChanged', 'Typst 包缓存超过限制。');
        addEntry(tree, seen, safe, false);
        tree.files.set(safe, value);
      } else fail('contentChanged', 'Typst 包缓存包含特殊文件。');
    }
  }
  const manifest = tree.files.get('typst.toml');
  if (!manifest) fail('contentChanged', 'Typst 包缓存缺少 typst.toml。');
  const entrypoint = manifestIdentity(manifest, expected, 'contentChanged');
  if (!tree.files.has(entrypoint)) fail('contentChanged', 'Typst 包缓存缺少清单入口文件。');
  return tree;
}

async function writeTree(root: string, tree: PackageTree): Promise<void> {
  const directories = [...tree.directories].sort(
    (left, right) => left.split('/').length - right.split('/').length || left.localeCompare(right),
  );
  for (const relativePath of directories)
    await mkdir(join(root, ...relativePath.split('/')), { recursive: true, mode: 0o700 });
  for (const [relativePath, value] of tree.files) {
    const path = join(root, ...relativePath.split('/'));
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const handle = await open(path, 'wx', 0o600);
    try {
      await handle.writeFile(value);
    } finally {
      await handle.close();
    }
  }
}

async function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise<T>((resolveValue, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', abort);
      action();
    };
    const abort = () => finish(() => reject(signal.reason));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => finish(() => resolveValue(value)),
      (error) => finish(() => reject(error)),
    );
    if (signal.aborted) abort();
  });
}

async function exclusive<T>(
  key: string,
  signal: AbortSignal | undefined,
  action: () => Promise<T>,
): Promise<T> {
  const previous = queues.get(key);
  let release = () => {};
  const held = new Promise<void>((resolveValue) => {
    release = resolveValue;
  });
  const chain = (previous ?? Promise.resolve()).then(() => held);
  queues.set(key, chain);
  try {
    await untilAborted(previous ?? Promise.resolve(), signal);
    signal?.throwIfAborted();
    return await action();
  } finally {
    release();
    // Keep the entry until the predecessor settles. Otherwise an aborted waiter
    // removes the lock and lets a later acquire run beside the current holder.
    void chain.then(
      () => {
        if (queues.get(key) === chain) queues.delete(key);
      },
      () => {
        if (queues.get(key) === chain) queues.delete(key);
      },
    );
  }
}

async function emptyTarget(path: string): Promise<boolean> {
  try {
    const metadata = await lstat(path);
    if (!metadata.isDirectory() || metadata.isSymbolicLink())
      fail('permissionDenied', 'Typst 包暂存目标不是普通目录。');
    if ((await readdir(path)).length) fail('permissionDenied', 'Typst 包暂存目标不是空目录。');
    return true;
  } catch (error) {
    if (error instanceof OperationError) throw error;
    if (errorCode(error) === 'ENOENT') return false;
    fail('permissionDenied', 'Typst 包暂存目标不可访问。');
  }
}

async function publishDirectory(source: string, target: string): Promise<void> {
  if (await emptyTarget(target)) {
    try {
      await rmdir(target);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') fail('permissionDenied', 'Typst 包暂存目标已被占用。');
    }
  }
  try {
    await rename(source, target);
  } catch (error) {
    if (['EEXIST', 'ENOTEMPTY', 'ENOTDIR', 'EISDIR'].includes(errorCode(error) ?? ''))
      fail('permissionDenied', 'Typst 包暂存目标已被占用。');
    throw error;
  }
}

/** Acquires only exact, versioned packages from Typst's official preview registry. */
export class TypstPackages {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = resolve(directory);
  }

  private path(name: string, version: string): string {
    return join(this.directory, name, version);
  }

  async acquire(
    name: string,
    version: string,
    check: () => Promise<void>,
    signal?: AbortSignal,
  ): Promise<Identity> {
    const expected = validateIdentity(name, version);
    signal?.throwIfAborted();
    await check();
    signal?.throwIfAborted();
    const cachePath = this.path(name, version);
    const parent = await cacheParent(this.directory, name);
    if (parent && (await readCache(join(parent, version), expected))) {
      await check();
      signal?.throwIfAborted();
      return expected;
    }
    await ensureDirectory(this.directory, 'permissionDenied');
    return exclusive(cachePath, signal, async () => {
      await check();
      signal?.throwIfAborted();
      const currentParent = await cacheParent(this.directory, name);
      if (currentParent && (await readCache(join(currentParent, version), expected))) {
        await check();
        signal?.throwIfAborted();
        return expected;
      }
      const tree = await unpack(await download(name, version, signal), expected);
      const staging = await mkdtemp(join(this.directory, '.staging-'));
      try {
        await writeTree(staging, tree);
        await check();
        signal?.throwIfAborted();
        await ensureDirectory(join(this.directory, name), 'permissionDenied');
        await rename(staging, cachePath).catch(async (error) => {
          if (errorCode(error) !== 'EEXIST' && errorCode(error) !== 'ENOTEMPTY') throw error;
          if (!(await readCache(cachePath, expected)))
            fail('contentChanged', 'Typst 包缓存发布冲突。');
        });
        return expected;
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => {});
      }
    });
  }

  async stage(name: string, version: string, target: string): Promise<boolean> {
    const expected = validateIdentity(name, version);
    const parent = await cacheParent(this.directory, name);
    const tree = parent ? await readCache(join(parent, version), expected) : undefined;
    if (!tree) return false;
    await emptyTarget(target);
    const targetParent = dirname(target);
    await mkdir(targetParent, { recursive: true, mode: 0o700 });
    const staging = await mkdtemp(join(targetParent, '.typst-stage-'));
    try {
      await writeTree(staging, tree);
      await publishDirectory(staging, target);
      return true;
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => {});
    }
  }
}
