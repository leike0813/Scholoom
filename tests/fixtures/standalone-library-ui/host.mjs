import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, realpath, symlink, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { Broker } from '@scholoom/broker';
import {
  LiteratureCatalog,
  libraryAttachmentReadHandlers,
  libraryAttachmentReadOperations,
  libraryBasicHandlers,
  libraryBasicOperations,
  libraryGrantHandlers,
  libraryGrantOperations,
  libraryRecordReadHandlers,
  libraryRecordReadOperations,
  libraryUpdateHandlers,
  libraryUpdateOperations,
} from '@scholoom/library/node';
import { OperationError } from '@scholoom/protocol/core';

export const readMethods = [
  'library.status',
  'library.list',
  'library.get',
  'library.batch',
  'library.attachments',
  'library.readAttachment',
];
export const writeMethods = ['library.ingest', 'library.update', 'library.importFiles'];
export const recordReadMethods = ['library.record', 'library.attachment'];
export const rendererMethods = [...readMethods, ...writeMethods];

const inside = (root, path) => {
  const part = relative(root, path);
  return part === '' || (!part.startsWith(`..${sep}`) && part !== '..');
};

/**
 * Trusted host around one library instance. The renderer only reaches the
 * declared operations; grants, gates and evidence stay with the runner.
 */
export async function createHost({ profile, sampleDirectory, additionalMethods = [], extension }) {
  await mkdir(sampleDirectory, { recursive: true });
  const sampleRoot = await realpath(sampleDirectory);
  const listeners = new Set();
  const requests = [];
  const blockers = new Map();
  let revision = 0;
  let gate;
  const catalog = new LiteratureCatalog(profile, () => {
    revision++;
    for (const listener of listeners) {
      try {
        listener();
      } catch {}
    }
  });
  await catalog.initialize();
  await catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  const libraryId = catalog.status().id;
  const broker = new Broker({
    ...libraryBasicOperations,
    ...libraryGrantOperations,
    ...libraryUpdateOperations,
    ...libraryRecordReadOperations,
    ...libraryAttachmentReadOperations,
  });
  broker.register('fixture-basic', libraryBasicHandlers(catalog));
  broker.register('fixture-grant', libraryGrantHandlers(catalog));
  broker.register('fixture-update', libraryUpdateHandlers(catalog));
  broker.register('fixture-record', libraryRecordReadHandlers(catalog));
  // The basic handlers already provide library.status and library.readAttachment.
  broker.register('fixture-attachment', {
    'library.attachment': libraryAttachmentReadHandlers(catalog)['library.attachment'],
  });
  const context = {
    moduleId: 'standalone-library-ui',
    principal: { kind: 'human', id: 'fixture-host' },
    role: 'host',
    instanceId: randomUUID(),
  };
  const reads = broker.consumer(context, [...readMethods, ...recordReadMethods]);
  const writes = broker.consumer(context, writeMethods);
  const scope = broker.consumer(context, readMethods);
  const grants = broker.consumer(context, ['library.grant']);
  const allowed = new Set([...rendererMethods, ...additionalMethods]);

  async function samplePath(path) {
    if (typeof path !== 'string' || !isAbsolute(path))
      throw new OperationError('invalidRequest', '材料需明确本机绝对路径。');
    const target = await realpath(path);
    if (!inside(sampleRoot, target))
      throw new OperationError('permissionDenied', '仅允许固定样例目录中的普通文件。');
    return target;
  }

  async function call(method, input) {
    if (!input || typeof input !== 'object')
      throw new OperationError('permissionDenied', '宿主未允许该操作。');
    const known = allowed.has(method);
    if (!known && !extension) throw new OperationError('permissionDenied', '宿主未允许该操作。');
    let request = input;
    if (method === 'library.importFiles')
      request = { ...input, paths: await Promise.all(input.paths.map(samplePath)) };
    if (writeMethods.includes(method) && !catalog.status().write)
      throw new OperationError('permissionDenied', '宿主未开放写入。');
    requests.push({ sequence: requests.length + 1, method, input: request });
    const blocker = blockers.get(method);
    if (blocker && !blocker.reply) await blocker.promise;
    if (gate?.method === method) {
      gate.remaining--;
      if (gate.remaining < 0) {
        gate = undefined;
        await grants.call('library.grant', {
          read: false,
          write: false,
          send: false,
          autoBackup: false,
        });
      }
    }
    const result = await (!known
      ? extension(method, request)
      : writeMethods.includes(method)
        ? writes.call(method, request)
        : reads.call(method, request));
    if (blocker?.reply) {
      blocker.ready = true;
      await blocker.promise;
    }
    return result;
  }

  async function control(action, input = {}) {
    switch (action) {
      case 'status':
        return { libraryId, status: catalog.status(), revision, sampleRoot };
      case 'grant':
        return { status: await grants.call('library.grant', input) };
      case 'gate':
        gate = { method: input.method, remaining: Number(input.after ?? 0) };
        return { gate: { method: input.method, after: input.after ?? 0 } };
      case 'block': {
        const method = String(input.method ?? '');
        if (!method) throw new OperationError('invalidRequest', '缺少操作名。');
        blockers.get(method)?.release();
        let release;
        const promise = new Promise((resolve) => {
          release = resolve;
        });
        blockers.set(method, { promise, release, reply: input.reply === true, ready: false });
        return { blocked: method };
      }
      case 'release': {
        const method = input.method ? String(input.method) : undefined;
        const released = [];
        for (const [name, blocker] of blockers) {
          if (method && name !== method) continue;
          blocker.release();
          blockers.delete(name);
          released.push(name);
        }
        return { released };
      }
      case 'dump':
        return {
          libraryId,
          status: catalog.status(),
          revision,
          sampleRoot,
          heldReplies: [...blockers]
            .filter(([, blocker]) => blocker.ready)
            .map(([method]) => method),
          requests: requests.map(({ method, input: value }) => ({ method, input: value })),
        };
      case 'batches': {
        const records = [];
        for (const request of requests) {
          if (request.method !== 'library.ingest' && request.method !== 'library.importFiles')
            continue;
          const batchId = request.input.batchId;
          const value = await reads.call('library.batch', { batchId, limit: 25 });
          records.push({
            request: request.method,
            batchId,
            batch: value.batch,
            entries: value.entries.map((entry) => ({
              index: entry.index,
              state: entry.state,
              ...(entry.sourceId ? { sourceId: entry.sourceId } : {}),
              ...(entry.attachmentId ? { attachmentId: entry.attachmentId } : {}),
            })),
          });
        }
        return { batches: records };
      }
      case 'catalog': {
        const page = await reads.call('library.list', { offset: 0, limit: 100 });
        const sources = [];
        for (const source of page.sources) {
          const attachments = await reads.call('library.attachments', {
            sourceId: source.id,
            offset: 0,
            limit: 100,
          });
          sources.push({
            id: source.id,
            title: source.metadata.title,
            revision: source.revision,
            version: source.version,
            attachments: attachments.attachments.map((attachment) => ({
              id: attachment.id,
              name: attachment.name,
              byteLength: attachment.byteLength,
              materialVersionId: attachment.materialVersionId,
              libraryId: attachment.libraryId,
              state: attachment.state,
            })),
          });
        }
        return { libraryId, status: catalog.status(), sources };
      }
      case 'scope': {
        const checks = [];
        for (const method of writeMethods) {
          try {
            await scope.call(method, {});
            checks.push({ method, allowed: true });
          } catch (error) {
            checks.push({ method, allowed: false, code: error?.code });
          }
        }
        let grantAllowed = true;
        try {
          await Reflect.apply(scope.call, scope, [
            'library.grant',
            { read: true, write: true, send: false, autoBackup: false },
          ]);
        } catch {
          grantAllowed = false;
        }
        return { checks, grantAllowed };
      }
      case 'symlink': {
        const outside = `${sampleRoot}/../outside-secret.bin`;
        const link = `${sampleRoot}/${randomUUID()}.bin`;
        await writeFile(outside, 'fixture outside bytes', { flag: 'a' });
        await symlink(outside, link);
        try {
          const result = await call('library.importFiles', {
            batchId: randomUUID(),
            paths: [link],
            purpose: 'symlink-escape',
            version: 'fixture-symlink',
            origin: 'standalone-library-ui',
            storage: 'managed',
          }).then(
            () => ({ accepted: true }),
            (error) => ({ accepted: false, code: error?.code }),
          );
          assert.equal(result.accepted, false);
          return result;
        } finally {
          await unlink(link).catch(() => {});
          await unlink(outside).catch(() => {});
        }
      }
      case 'linked': {
        const outside = `${sampleRoot}/../outside-linked.bin`;
        await writeFile(outside, 'fixture outward linked bytes', { flag: 'a' });
        try {
          const result = await call('library.importFiles', {
            batchId: randomUUID(),
            paths: [outside],
            purpose: 'outward-linked',
            version: 'fixture-linked',
            origin: 'standalone-library-ui',
            storage: 'linked',
          }).then(
            () => ({ accepted: true }),
            (error) => ({ accepted: false, code: error?.code }),
          );
          assert.equal(result.accepted, false);
          return result;
        } finally {
          await unlink(outside).catch(() => {});
        }
      }
      default:
        throw new OperationError('invalidRequest', '未知控制动作。');
    }
  }

  return {
    libraryId,
    sampleRoot,
    catalog,
    call,
    control,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    status: () => catalog.status(),
    async close() {
      await catalog.close();
    },
  };
}
