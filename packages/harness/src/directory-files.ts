import { randomUUID } from 'node:crypto';
import { ResourceAccess } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import { type ProjectFilePort, projectLimits } from '@scholoom/protocol/projects';

/** Access kinds a host authorizes independently for the selected directory. */
export type DirectoryAccess = 'read' | 'write' | 'create' | 'overwrite' | 'send';

/** Host decision for one access kind; throwing denies the call. */
export type DirectoryAuthorization = (
  access: DirectoryAccess,
  context: CallContext,
) => void | Promise<void>;

export type DirectoryFileOptions = {
  /** The single directory the host selected. */
  root: string;
  /** Trusted call identity; request parameters cannot widen it. */
  context: CallContext;
  /** Host decision per access kind. */
  authorize: DirectoryAuthorization;
  /** Identity reported to the harness; defaults to `directory`. */
  projectId?: string;
};

/**
 * Composes the shared file backend over one host-selected directory. Reads,
 * searches and conditional writes stay inside the selected root, and every call
 * is checked against the authorization the host bound to the trusted context.
 */
export async function openDirectoryFiles(options: DirectoryFileOptions): Promise<ProjectFilePort> {
  const { context, authorize } = options;
  const projectId = options.projectId ?? 'directory';
  const resources = new ResourceAccess('directory');
  const reference = await resources.bind({
    root: options.root,
    owner: `${context.principal.kind}:${context.principal.id}`,
    consumers: [context.moduleId],
    check: () => context.signal?.throwIfAborted(),
  });
  const bases = new Map<string, { path: string; content: string; fileId: string; basis: string }>();
  const permit = async (access: DirectoryAccess) => {
    await authorize(access, context);
  };
  const local = (path: string) => path.replace(/^\/+/, '');

  return {
    'project.check': async ({ access }) => {
      await permit(access);
      return { ok: true as const };
    },
    'project.path': async ({ path, allowMissing }) =>
      resources.resolve(reference, local(path), context, allowMissing === true),
    'project.material': async ({ path }) => {
      await permit('read');
      const state = await resources.inspect(reference, local(path), context);
      if (!state.file || state.file.directory)
        throw new OperationError('invalidRequest', '材料必须是普通文件。');
      return {
        projectId,
        fileId: state.file.fileId,
        nativePath: state.nativePath,
        basis: state.file.basis,
      };
    },
    'files.list': async ({ path, offset, limit, version }) => {
      await permit('read');
      const base = local(path ?? '').replace(/\/+$/, '');
      const result = await resources.list(
        reference,
        base,
        context,
        offset ?? 0,
        limit ?? 100,
        version,
      );
      await permit('read');
      return {
        entries: result.entries.map((entry) => ({
          name: entry.name,
          kind: entry.directory ? ('dir' as const) : ('file' as const),
          path: base ? `${base}/${entry.name}` : entry.name,
        })),
        version: result.version,
        offset: result.offset,
        ...(result.nextOffset === undefined ? {} : { nextOffset: result.nextOffset }),
      };
    },
    'files.read': async ({ path, offset }) => {
      await permit('read');
      const target = local(path);
      const start = offset ?? 0;
      const result = await resources.read(
        reference,
        target,
        context,
        start,
        projectLimits.fileBytes,
      );
      await permit('read');
      const truncated = start > 0 || result.nextOffset !== undefined;
      let content: string;
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(
          Buffer.from(result.base64, 'base64'),
        );
      } catch {
        throw new OperationError('invalidRequest', '本期仅支持 UTF-8 文本材料。');
      }
      if (content.includes('\0'))
        throw new OperationError('invalidRequest', '本期仅支持 UTF-8 文本材料。');
      const basis = randomUUID();
      if (!truncated) {
        if (bases.size >= 100) bases.delete(bases.keys().next().value as string);
        bases.set(basis, { path: target, content, fileId: result.fileId, basis: result.basis });
      }
      return { fileId: result.fileId, path: target, content, basis, truncated };
    },
    'project.saveFile': async ({ path, content, basis, expectedFileId }) => {
      await permit('write');
      const target = local(path);
      const read = basis ? bases.get(basis) : undefined;
      if (basis && (!read || read.path !== target))
        throw new OperationError('contentChanged', '读取依据失效，请重新读取。');
      if (Buffer.byteLength(content, 'utf8') > projectLimits.fileBytes)
        throw new OperationError('tooLarge', '文件超过本期编辑上限。');
      const state = await resources.inspect(reference, target, context);
      const exists = state.file !== undefined && !state.file.directory;
      if (!read) {
        // Without prior evidence a write may only create.
        if (exists) throw new OperationError('contentChanged', '新建目标已存在，不能覆盖。');
        await permit('create');
      } else {
        if (!exists) throw new OperationError('notFound', '目标不存在，请重新读取。');
        if (state.file?.fileId !== read.fileId)
          throw new OperationError('contentChanged', '文件身份已变化，请重新读取。');
        if (expectedFileId !== undefined && expectedFileId !== state.file.fileId)
          throw new OperationError('contentChanged', '文件身份或位置已变化，请重新读取。');
        await permit('overwrite');
      }
      const written = await resources.write(reference, target, content, context, {
        ...(read ? { expectedBasis: read.basis } : {}),
        check: async () => {
          await permit('send');
          await permit('write');
          await permit(read ? 'overwrite' : 'create');
        },
      });
      return {
        id: randomUUID(),
        fileId: written.fileId,
        basis: written.basis,
        path: target,
        before: read?.content ?? '',
        after: content,
        createdAt: new Date().toISOString(),
        created: written.created,
      };
    },
  };
}
