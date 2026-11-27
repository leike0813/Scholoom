import { randomUUID } from 'node:crypto';
import { type BigIntStats, constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import type { ResourceReference } from '@scholoom/protocol/platform';
import { atomicPrivateFile } from './private-files.js';

export const fileFingerprint = (stat: BigIntStats): string =>
  [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');

/** Identity of a file entry; a replaced file receives a new identity. */
export const fileIdentity = (stat: BigIntStats): string => `${stat.dev}:${stat.ino}`;

/** Largest file a single scoped write may publish or compare. */
const maxWriteBytes = 8 * 1024 * 1024;
const publications = new Map<string, Promise<unknown>>();

export type ResourceBinding = {
  readonly root: string;
  readonly owner: string;
  readonly consumers: readonly string[];
  readonly check: () => void;
};
type BoundResource = ResourceBinding & { identity: string };

/** Scoped state of one file entry. */
export type ResourceFile = {
  readonly fileId: string;
  readonly basis: string;
  readonly size: number;
  readonly directory: boolean;
};

export class ResourceAccess {
  private readonly bindings = new Map<string, BoundResource>();
  constructor(private readonly endpoint: string) {}

  async bind(binding: ResourceBinding): Promise<ResourceReference> {
    const root = await realpath(binding.root);
    const stat = await lstat(root, { bigint: true });
    if (!stat.isDirectory()) throw new OperationError('invalidRequest', '资源根必须是目录。');
    const id = randomUUID();
    this.bindings.set(id, {
      ...binding,
      root,
      consumers: [...binding.consumers],
      identity: fileIdentity(stat),
    });
    return { id, owner: binding.owner, endpoint: this.endpoint, kind: 'directory' };
  }

  revoke(reference: ResourceReference): void {
    this.bindings.delete(reference.id);
  }

  private async binding(
    reference: ResourceReference,
    context: CallContext,
  ): Promise<BoundResource> {
    context.signal?.throwIfAborted();
    const binding = this.bindings.get(reference.id);
    if (
      !binding ||
      reference.endpoint !== this.endpoint ||
      reference.owner !== binding.owner ||
      reference.kind !== 'directory' ||
      !binding.consumers.includes(context.moduleId)
    )
      throw new OperationError('permissionDenied', '资源不可用于当前调用。');
    await this.checkBinding(reference, binding, context);
    return binding;
  }

  private async checkBinding(
    reference: ResourceReference,
    binding: BoundResource,
    context: CallContext,
  ) {
    const current = await lstat(binding.root, { bigint: true });
    if (
      !current.isDirectory() ||
      fileIdentity(current) !== binding.identity ||
      (await realpath(binding.root)) !== binding.root
    )
      throw new OperationError('contentChanged', '资源根身份已变化。');
    if (this.bindings.get(reference.id) !== binding)
      throw new OperationError('permissionDenied', '资源授权已撤回。');
    binding.check();
    context.signal?.throwIfAborted();
  }

  private within(root: string, target: string): boolean {
    const local = relative(root, target);
    return !isAbsolute(local) && local !== '..' && !local.startsWith(`..${sep}`);
  }

  private async locate(reference: ResourceReference, path: string, context: CallContext) {
    const binding = await this.binding(reference, context);
    const candidate = resolve(binding.root, path);
    if (!this.within(binding.root, candidate))
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    const target = await realpath(candidate);
    if (!this.within(binding.root, target))
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    return { binding, target };
  }

  /** Canonical parent of a target; undefined when the parent does not exist. */
  private async parentOf(
    binding: ResourceBinding,
    candidate: string,
  ): Promise<{ parent: string; target: string } | undefined> {
    let parent: string;
    try {
      parent = await realpath(dirname(candidate));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return undefined;
    }
    if (!this.within(binding.root, parent))
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    return { parent, target: join(parent, basename(candidate)) };
  }

  /** Native path of a scoped target; a missing target keeps its resolved parent. */
  async resolve(
    reference: ResourceReference,
    path: string,
    context: CallContext,
    allowMissing = false,
  ): Promise<string> {
    const binding = await this.binding(reference, context);
    const candidate = resolve(binding.root, path);
    if (!this.within(binding.root, candidate))
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    if (candidate === binding.root) return binding.root;
    if (!allowMissing) {
      const target = await realpath(candidate);
      if (!this.within(binding.root, target))
        throw new OperationError('permissionDenied', '资源路径超出范围。');
      return target;
    }
    const resolved = await this.parentOf(binding, candidate);
    if (!resolved) throw new OperationError('notFound', '目标目录不存在。');
    return resolved.target;
  }

  /** Scoped state of a path without reading its content. */
  async inspect(
    reference: ResourceReference,
    path: string,
    context: CallContext,
  ): Promise<{ nativePath: string; file?: ResourceFile }> {
    const binding = await this.binding(reference, context);
    const candidate = resolve(binding.root, path);
    if (!this.within(binding.root, candidate))
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    let target: string | undefined;
    try {
      target = await realpath(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (target === undefined) {
      const resolved = await this.parentOf(binding, candidate);
      return { nativePath: resolved ? resolved.target : candidate };
    }
    if (!this.within(binding.root, target))
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    const stat = await lstat(target, { bigint: true });
    await this.checkBinding(reference, binding, context);
    return {
      nativePath: target,
      file: {
        fileId: fileIdentity(stat),
        basis: fileFingerprint(stat),
        size: Number(stat.size),
        directory: stat.isDirectory(),
      },
    };
  }

  async read(
    reference: ResourceReference,
    path: string,
    context: CallContext,
    offset = 0,
    limit = 262144,
  ) {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 262144
    )
      throw new OperationError('invalidRequest', '读取范围无效。');
    const { binding, target } = await this.locate(reference, path, context);
    const located = await lstat(target, { bigint: true });
    if (!located.isFile()) throw new OperationError('invalidRequest', '只能读取普通文件。');
    const handle = await open(
      target,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile()) throw new OperationError('invalidRequest', '只能读取普通文件。');
      if (before.dev !== located.dev || before.ino !== located.ino)
        throw new OperationError('contentChanged', '资源目标已变化。');
      const buffer = Buffer.alloc(Math.min(limit, Math.max(0, Number(before.size) - offset)));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
      const after = await handle.stat({ bigint: true });
      const currentTarget = await realpath(resolve(binding.root, path));
      const current = await lstat(currentTarget, { bigint: true });
      await this.checkBinding(reference, binding, context);
      if (
        currentTarget !== target ||
        before.dev !== current.dev ||
        before.ino !== current.ino ||
        fileFingerprint(before) !== fileFingerprint(after)
      )
        throw new OperationError('contentChanged', '读取期间资源已变化。');
      return {
        base64: buffer.subarray(0, bytesRead).toString('base64'),
        byteLength: Number(before.size),
        fileId: fileIdentity(before),
        basis: fileFingerprint(before),
        ...(offset + bytesRead < before.size ? { nextOffset: offset + bytesRead } : {}),
      };
    } finally {
      await handle.close();
    }
  }

  async list(
    reference: ResourceReference,
    path: string,
    context: CallContext,
    offset = 0,
    limit = 100,
    version?: string,
  ) {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      throw new OperationError('invalidRequest', '枚举范围无效。');
    const { binding, target } = await this.locate(reference, path, context);
    const before = fileFingerprint(await lstat(target, { bigint: true }));
    if (version && version !== before)
      throw new OperationError('contentChanged', '目录已变化，请重新读取。');
    const directory = await opendir(target, { bufferSize: 32 });
    const entries: { name: string; directory: boolean }[] = [];
    let seen = 0;
    let more = false;
    for await (const entry of directory) {
      context.signal?.throwIfAborted();
      if (!entry.isFile() && !entry.isDirectory()) continue;
      if (seen++ < offset) continue;
      if (entries.length === limit) {
        more = true;
        break;
      }
      entries.push({ name: entry.name, directory: entry.isDirectory() });
    }
    const after = fileFingerprint(await lstat(target, { bigint: true }));
    const current = await realpath(resolve(binding.root, path));
    await this.checkBinding(reference, binding, context);
    if (before !== after || current !== target)
      throw new OperationError('contentChanged', '目录已变化，请重新读取。');
    return { entries, version: before, offset, ...(more ? { nextOffset: offset + limit } : {}) };
  }

  /**
   * A missing basis permits creation. An overwrite checks the original basis before publication.
   */
  async write(
    reference: ResourceReference,
    path: string,
    content: string,
    context: CallContext,
    options: { expectedBasis?: string; check: () => Promise<void> },
  ): Promise<{ fileId: string; basis: string; created: boolean }> {
    const bytes = Buffer.from(content, 'utf8');
    if (bytes.byteLength > maxWriteBytes)
      throw new OperationError('tooLarge', '文件超过写入上限。');
    const binding = await this.binding(reference, context);
    const candidate = resolve(binding.root, path);
    if (!this.within(binding.root, candidate))
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    if (candidate === binding.root)
      throw new OperationError('invalidRequest', '写入目标必须是普通文件。');
    const resolved = await this.parentOf(binding, candidate);
    if (!resolved) throw new OperationError('notFound', '目标目录不存在。');
    const { parent, target } = resolved;
    const previous = publications.get(target);
    const publication = Promise.resolve(previous)
      .catch(() => {})
      .then(() => this.publish(reference, path, binding, context, options, parent, target, bytes));
    publications.set(target, publication);
    try {
      return await publication;
    } finally {
      if (publications.get(target) === publication) publications.delete(target);
    }
  }

  private async publish(
    reference: ResourceReference,
    path: string,
    binding: BoundResource,
    context: CallContext,
    options: { expectedBasis?: string; check: () => Promise<void> },
    parent: string,
    target: string,
    bytes: Uint8Array,
  ) {
    await this.checkBinding(reference, binding, context);
    const parentIdentity = await lstat(parent, { bigint: true });
    if (!parentIdentity.isDirectory() || (await realpath(parent)) !== parent)
      throw new OperationError('permissionDenied', '资源路径超出范围。');
    let publication: { create: true } | { create: false; basis: string; mode: number } = {
      create: true,
    };
    if (options.expectedBasis !== undefined) {
      const current = await lstat(target, { bigint: true });
      if (
        !current.isFile() ||
        current.nlink !== 1n ||
        fileFingerprint(current) !== options.expectedBasis
      )
        throw new OperationError('contentChanged', '文件已变化，请重新读取。');
      publication = {
        create: false,
        basis: options.expectedBasis,
        mode: Number(current.mode & 0o777n),
      };
    }
    await options.check();
    await this.checkBinding(reference, binding, context);
    const writtenId = await atomicPrivateFile(
      parent,
      basename(target),
      bytes,
      parentIdentity,
      publication,
    );
    try {
      await options.check();
      const { file } = await this.inspect(reference, path, context);
      if (!file || file.directory || file.fileId !== writtenId)
        throw new Error('published file identity changed');
      return { fileId: file.fileId, basis: file.basis, created: publication.create };
    } catch {
      throw new OperationError('outcomeUnknown', '文件已发布，当前结果待核查。');
    }
  }
}
