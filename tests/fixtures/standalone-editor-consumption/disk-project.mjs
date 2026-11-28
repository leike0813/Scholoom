import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileFingerprint } from '@scholoom/platform/node';
import { OperationError } from '@scholoom/protocol/core';
import { resourceFormatForName } from '@scholoom/protocol/resources';

/** Fixed fixture files with a single host-owned write path. */
export async function diskProject(directory, canRead = () => true) {
  const root = await realpath(directory);
  const projectId = 'standalone-project';
  const pending = new Map();
  const original = new Map();
  let granted = true;
  let writeQueue = Promise.resolve();
  const check = (id) => {
    if (!granted || id !== projectId)
      throw new OperationError('permissionDenied', '项目不可访问。');
  };
  const file = (path) => {
    const target = resolve(root, path);
    if (!target.startsWith(root + sep) || path.split('/').includes('..'))
      throw new OperationError('permissionDenied', '文件不在项目中。');
    return target;
  };
  const read = async (path) => {
    check(projectId);
    if (!canRead(path)) throw new OperationError('permissionDenied', '来源不可读取。');
    const target = file(path);
    const metadata = await lstat(target, { bigint: true });
    if (!metadata.isFile() || (await realpath(target)) !== target)
      throw new OperationError('permissionDenied', '仅可读取样本项目内的普通文件。');
    const bytes = await readFile(target);
    const basis = fileFingerprint(metadata);
    if (fileFingerprint(await lstat(target, { bigint: true })) !== basis)
      throw new OperationError('contentChanged', '文件已改动。');
    check(projectId);
    return { path, target, bytes, basis };
  };
  const idFor = (path) => encodeURIComponent(path);
  const pathFor = (id) => decodeURIComponent(id);
  const descriptor = (value) => ({
    ref: { source: 'project', projectId, fileId: idFor(value.path) },
    name: basename(value.path),
    path: value.path,
    basis: value.basis,
    format: resourceFormatForName(value.path),
    capabilities: {
      read: true,
      write: true,
      render: /\.(md|qmd|tex|typ)$/i.test(value.path),
      readingRecords: false,
    },
  });
  const describe = async (locator) => {
    if (locator.source !== 'project')
      throw new OperationError('permissionDenied', '来源不受支持。');
    check(locator.projectId);
    return descriptor(await read(locator.fileId ? pathFor(locator.fileId) : locator.path));
  };
  const readResource = async ({ ref, basis, offset = 0, limit = 262144, encoding }) => {
    if (ref.source !== 'project') throw new OperationError('permissionDenied', '来源不受支持。');
    check(ref.projectId);
    const value = await read(pathFor(ref.fileId));
    if (value.basis !== basis) throw new OperationError('contentChanged', '文件已改动。');
    const content = encoding === 'base64' ? value.bytes : value.bytes.toString('utf8');
    const part = content.slice(offset, offset + limit);
    return {
      ref,
      basis,
      offset,
      size: content.length,
      unit: encoding === 'base64' ? 'byte' : 'utf16',
      data: typeof part === 'string' ? part : part.toString('base64'),
      truncated: false,
      ...(offset + part.length < content.length ? { nextOffset: offset + part.length } : {}),
    };
  };
  const transfer = (id, state) => ({
    id,
    projectId,
    state,
    total: 1,
    completed: Number(state === 'complete'),
    entries: [],
  });
  const documents = {
    async check(id) {
      check(id);
    },
    async locate(id, fileId) {
      check(id);
      return (await read(pathFor(fileId))).path;
    },
    async read(id, path) {
      check(id);
      const value = await read(path);
      return {
        path,
        fileId: idFor(path),
        basis: value.basis,
        content: value.bytes.toString('utf8'),
        truncated: false,
      };
    },
    async material(id, path) {
      check(id);
      const value = await read(path);
      return { projectId, fileId: idFor(path), nativePath: value.target, basis: value.basis };
    },
    async importBegin({ projectId: id, operationId, destination, entries }) {
      check(id);
      if (entries.length !== 1 || entries[0].kind !== 'file')
        throw new OperationError('invalidRequest', '样本仅接收一个文件。');
      const target = file(join(destination, entries[0].path));
      const parent = await realpath(dirname(target));
      if (parent !== dirname(target))
        throw new OperationError('permissionDenied', '目标目录已变化。');
      let upload = pending.get(operationId);
      if (!upload) {
        const exists = await lstat(target).then(
          () => true,
          (error) => {
            if (error.code === 'ENOENT') return false;
            throw error;
          },
        );
        upload = {
          target,
          state: exists ? 'conflict' : 'uploading',
          bytes: Buffer.alloc(0),
          size: entries[0].size,
        };
        pending.set(operationId, upload);
      } else if (upload.target !== target || upload.size !== entries[0].size) {
        throw new OperationError('invalidRequest', '操作身份已用于不同的目标。');
      }
      return transfer(operationId, upload.state);
    },
    async importChunk({ projectId: id, operationId, path, offset, base64 }) {
      check(id);
      const upload = pending.get(operationId);
      const chunk = Buffer.from(base64, 'base64');
      if (
        upload?.state !== 'uploading' ||
        basename(upload.target) !== path ||
        upload.bytes.length !== offset ||
        offset + chunk.length > upload.size
      )
        throw new OperationError('invalidRequest', '上传分片不匹配。');
      upload.bytes = Buffer.concat([upload.bytes, chunk]);
      return { ok: true };
    },
    async importFinish({ projectId: id, operationId }) {
      check(id);
      const upload = pending.get(operationId);
      if (!upload || upload.bytes.length !== upload.size)
        throw new OperationError('invalidRequest', '上传未完成。');
      if (upload.state === 'uploading') {
        try {
          await writeFile(upload.target, upload.bytes, { flag: 'wx' });
          upload.state = 'complete';
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          upload.state = 'conflict';
        }
      }
      return transfer(operationId, upload.state);
    },
  };
  const resources = {
    describe,
    read: readResource,
    async authorize(evidence) {
      for (const { ref } of evidence) {
        if (ref.source !== 'project')
          throw new OperationError('permissionDenied', '来源不受支持。');
        check(ref.projectId);
        if (!canRead(pathFor(ref.fileId)))
          throw new OperationError('permissionDenied', '来源不可读取。');
      }
    },
    async save({ ref, basis, content }) {
      const save = writeQueue.then(async () => {
        const value = await describe(ref);
        if (value.basis !== basis) throw new OperationError('contentChanged', '保存依据已变化。');
        const before = await read(value.path);
        if (before.basis !== basis) throw new OperationError('contentChanged', '保存依据已变化。');
        original.set(basis, { descriptor: value, content: before.bytes.toString('utf8') });
        await writeFile(before.target, content);
        return describe(ref);
      });
      writeQueue = save.then(
        () => {},
        () => {},
      );
      return save;
    },
  };
  return {
    projectId,
    documents,
    resources,
    root,
    setRead(value) {
      granted = value;
    },
    original(entry) {
      const value = original.get(entry.basis);
      if (!value) throw new OperationError('notFound', '原报告已不可读取。');
      return Promise.resolve(value);
    },
    transferStatus({ projectId: id, operationId }) {
      check(id);
      const upload = pending.get(operationId);
      if (!upload) throw new OperationError('notFound', '没有此导出。');
      return transfer(operationId, upload.state);
    },
    async image({ projectId: id, path }) {
      check(id);
      const image = await read(path);
      return { mimeType: 'image/png', data: image.bytes.toString('base64') };
    },
  };
}
