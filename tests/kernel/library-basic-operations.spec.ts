import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Broker } from '../../packages/broker/dist/index.js';
import {
  type BasicLibraryInputs,
  type BasicLibraryOutputs,
  LiteratureCatalog,
  libraryBasicHandlers,
  libraryBasicOperations,
  libraryGrantHandlers,
  libraryGrantOperations,
  libraryReadOperations,
  libraryRecordReadHandlers,
  libraryRecordReadOperations,
  libraryUpdateHandlers,
  libraryUpdateOperations,
  type UpdateLibraryInputs,
  type UpdateLibraryOutputs,
} from '../../packages/library/dist/node.js';
import type { LibraryInputs, LibraryOutputs } from '../../packages/protocol/dist/library.js';

test('standalone host bounds operation scopes and can reopen confirmed imports', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-consumer-'));
  const profile = join(root, 'profile');
  const contracts = {
    ...libraryBasicOperations,
    ...libraryGrantOperations,
    ...libraryUpdateOperations,
  };
  const context = {
    moduleId: 'consumer',
    principal: { kind: 'human', id: 'local' },
    role: 'host',
  } as const;
  let catalog = new LiteratureCatalog(profile, () => {});
  const ports = () => {
    const broker = new Broker<
      typeof contracts,
      BasicLibraryInputs & UpdateLibraryInputs,
      BasicLibraryOutputs & UpdateLibraryOutputs
    >(contracts);
    broker.register<keyof typeof libraryBasicOperations>('library', libraryBasicHandlers(catalog));
    broker.register<'library.grant'>('library-admin', libraryGrantHandlers(catalog));
    broker.register<keyof typeof libraryUpdateOperations>(
      'library',
      libraryUpdateHandlers(catalog),
    );
    const records = new Broker<
      typeof libraryRecordReadOperations,
      Pick<LibraryInputs, 'library.record'>,
      Pick<LibraryOutputs, 'library.record'>
    >(libraryRecordReadOperations);
    records.register<'library.record'>('library-record-read', libraryRecordReadHandlers(catalog));
    return {
      read: broker.consumer(
        context,
        Object.keys(libraryReadOperations) as (keyof typeof libraryReadOperations)[],
      ),
      write: broker.consumer(context, ['library.ingest', 'library.importFiles']),
      admin: broker.consumer(context, ['library.grant']),
      update: broker.consumer(context, ['library.update']),
      record: records.consumer(context, ['library.record']),
    };
  };
  const grants = { read: true, write: true, send: false, autoBackup: false };
  const input = {
    batchId: randomUUID(),
    format: 'csljson',
    json: JSON.stringify([
      { title: 'Independent evidence' },
      {
        title: 'Related evidence',
        type: 'article-journal',
        author: [{ family: 'Doe', given: 'Ada' }],
        issued: { 'date-parts': [[2024]] },
      },
    ]),
    origin: 'fixture',
    version: 'unspecified',
  } as const;
  try {
    await catalog.initialize();
    const { read, write, admin, update, record: recordPort } = ports();
    const { id: libraryId } = await read.call('library.status', {});
    const batch = (batchId: string) => read.call('library.batch', { batchId });
    await expect(write.call('library.ingest', input)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    await expect(batch(input.batchId)).rejects.toMatchObject({ code: 'notFound' });
    // Exercise the runtime boundary with a caller that bypasses TypeScript.
    // @ts-expect-error A JavaScript caller can still try a write through a typed read port.
    await expect(read.call('library.grant', grants)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    // @ts-expect-error The read port also refuses ingestion at runtime.
    await expect(read.call('library.ingest', input)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    expect(await read.call('library.list', {})).toEqual({ sources: [] });
    await admin.call('library.grant', grants);
    const unsupported = { ...input, batchId: randomUUID(), format: 'ris' } as const;
    await expect(write.call('library.ingest', unsupported)).rejects.toMatchObject({
      code: 'unavailable',
    });
    await expect(batch(unsupported.batchId)).rejects.toMatchObject({ code: 'notFound' });
    await write.call('library.ingest', input);
    await expect.poll(async () => (await batch(input.batchId)).batch.state).toBe('completed');
    const { entries } = await batch(input.batchId);
    const sourceId = entries[0]?.sourceId;
    assert(sourceId);
    const relatedId = entries[1]?.sourceId;
    assert(relatedId);
    const recordInput = { libraryId, sourceId, limit: 1 };
    const current = await recordPort.call('library.record', recordInput);
    expect(current).toMatchObject({ sourceId, citationKey: null });
    expect(
      catalog.commitRecords({
        libraryId,
        requestId: randomUUID(),
        changes: [
          {
            sourceId,
            revision: current.revision,
            key: { value: 'Smith2024', pinned: true, intent: 'explicit' },
          },
        ],
      }).state,
    ).toBe('committed');
    await expect(recordPort.call('library.record', recordInput)).resolves.toMatchObject({
      sourceId,
      revision: current.revision + 1,
      citationKey: { value: 'Smith2024', pinned: true },
    });
    await expect(
      recordPort.call('library.record', { ...recordInput, libraryId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
    // @ts-expect-error A JavaScript caller can still try an administration operation.
    await expect(recordPort.call('library.grant', grants)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    await expect(write.call('library.ingest', input)).resolves.toMatchObject({
      id: input.batchId,
      state: 'completed',
    });
    // The correction handler is selected on its own: it carries the record's revision
    // and keeps the fields the caller did not edit when the full update is submitted.
    const collection = catalog.saveCollection({ name: 'Evidence' });
    const related = await read.call('library.get', { sourceId: relatedId });
    const correction = {
      sourceId: relatedId,
      revision: related.revision,
      metadata: { ...related.metadata, title: 'Corrected evidence' },
      tags: ['review'],
      collectionIds: [collection.id],
      relatedIds: [sourceId],
    };
    await expect(update.call('library.update', correction)).resolves.toMatchObject({
      id: relatedId,
      revision: related.revision + 1,
      metadata: {
        title: 'Corrected evidence',
        type: 'article-journal',
        author: [{ family: 'Doe', given: 'Ada' }],
        issued: { 'date-parts': [[2024]] },
      },
      tags: ['review'],
      collectionIds: [collection.id],
      relatedIds: [sourceId],
    });
    // A competing correction still holding the previous revision is refused.
    await expect(update.call('library.update', correction)).rejects.toMatchObject({
      code: 'contentChanged',
    });
    // The read and the basic write scope keep their own bounds.
    // @ts-expect-error A JavaScript caller can still try a correction through a typed read port.
    await expect(read.call('library.update', correction)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    // @ts-expect-error The basic write port does not carry correction authority.
    await expect(write.call('library.update', correction)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    const file = join(root, 'evidence.html');
    const bytes = Buffer.from('<p>Evidence</p>'.repeat(20000));
    await writeFile(file, bytes);
    const importInput = {
      batchId: randomUUID(),
      paths: [file],
      sourceId,
      purpose: 'body',
      origin: 'fixture',
      version: 'unspecified',
    } as const;
    await write.call('library.importFiles', { ...importInput, paths: [file] });
    await expect.poll(async () => (await batch(importInput.batchId)).batch.state).toBe('completed');
    const attachment = (await read.call('library.attachments', { sourceId })).attachments[0];
    assert(attachment);
    await expect(
      catalog.document('library.documentInfo', {
        attachmentId: attachment.id,
        materialVersionId: attachment.materialVersionId,
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    await catalog.close();
    catalog = new LiteratureCatalog(profile, () => {});
    await catalog.initialize();
    const reopened = ports();
    await expect(reopened.read.call('library.status', {})).resolves.toMatchObject({
      id: libraryId,
      ...grants,
    });
    await expect(reopened.read.call('library.get', { sourceId })).resolves.toMatchObject({
      id: sourceId,
      metadata: { title: 'Independent evidence' },
    });
    await expect(reopened.read.call('library.get', { sourceId: relatedId })).resolves.toMatchObject(
      {
        id: relatedId,
        metadata: { title: 'Corrected evidence' },
        tags: ['review'],
        collectionIds: [collection.id],
        relatedIds: [sourceId],
      },
    );
    await expect(
      reopened.read.call('library.batch', { batchId: importInput.batchId }),
    ).resolves.toMatchObject({ batch: { state: 'completed' } });
    const parts: Buffer[] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const chunk: BasicLibraryOutputs['library.readAttachment'] = await reopened.read.call(
        'library.readAttachment',
        { attachmentId: attachment.id, offset },
      );
      expect(chunk).toMatchObject({
        attachmentId: attachment.id,
        materialVersionId: attachment.materialVersionId,
        byteLength: bytes.length,
        offset,
      });
      parts.push(Buffer.from(chunk.base64, 'base64'));
      offset = chunk.nextOffset;
    }
    expect(Buffer.concat(parts)).toEqual(bytes);
    await reopened.admin.call('library.grant', { ...grants, write: false });
    await expect(reopened.write.call('library.ingest', input)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    const revoked = await reopened.read.call('library.get', { sourceId: relatedId });
    await expect(
      reopened.update.call('library.update', {
        sourceId: relatedId,
        revision: revoked.revision,
        metadata: revoked.metadata,
        tags: revoked.tags,
        collectionIds: revoked.collectionIds,
        relatedIds: revoked.relatedIds,
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
    await expect(reopened.record.call('library.record', recordInput)).resolves.toMatchObject({
      sourceId,
      citationKey: { value: 'Smith2024' },
    });
    await reopened.admin.call('library.grant', grants);
    expect(
      await catalog.changeTrash(
        {
          libraryId,
          requestId: randomUUID(),
          target: { kind: 'source', id: relatedId },
          expectedRevision: revoked.revision,
          action: 'trash',
        },
        context.principal,
      ),
    ).toMatchObject({ state: 'committed' });
    await expect(
      reopened.record.call('library.record', { ...recordInput, sourceId: relatedId }),
    ).rejects.toMatchObject({ code: 'objectDeleted' });
    await reopened.admin.call('library.grant', { ...grants, read: false, write: false });
    await expect(reopened.record.call('library.record', recordInput)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
  } finally {
    await catalog.close();
  }
});
