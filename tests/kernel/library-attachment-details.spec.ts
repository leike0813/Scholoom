import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog, MaterialFiles } from '../../packages/library/dist/node.js';
import { MaterialReading } from '../../packages/material-reading/dist/material-reading.js';
import type { TrashTarget } from '../../packages/protocol/dist/library.js';

test('attachment information moves atomically while the original material and request remain stable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-attachment-details-'));
  const catalog = new LiteratureCatalog(
    join(root, 'profile'),
    () => {},
    undefined,
    new MaterialReading(),
  );
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  try {
    const path = join(root, 'original.html');
    const bytes = '<p>Independent material: 42 observations.</p>';
    await writeFile(path, bytes);
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      purpose: '正文',
      version: 'unspecified',
      origin: 'attachment-details',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const entry = catalog.batch({ batchId: batch.id }).entries[0];
    assert(entry?.attachmentId && entry.sourceId);
    const before = await catalog.attachment(entry.attachmentId);
    const reading = await catalog.saveReadingRecord({
      recordId: randomUUID(),
      attachmentId: before.id,
      materialVersionId: before.materialVersionId,
      kind: 'note',
      quote: '',
      body: 'Historical reading',
    });
    const targetBatch = catalog.ingest({
      batchId: randomUUID(),
      json: JSON.stringify([{ type: 'article-journal', title: 'Target' }]),
      version: 'unspecified',
      origin: 'attachment-details',
    });
    await expect
      .poll(() => catalog.batch({ batchId: targetBatch.id }).batch.state)
      .toBe('completed');
    const target = catalog.batch({ batchId: targetBatch.id }).entries[0]?.sourceId;
    assert(target);
    const input = {
      libraryId: catalog.status().id,
      requestId: randomUUID(),
      attachmentId: before.id,
      expectedRevision: before.metadataRevision,
      changes: { name: 'Readable display.pdf', purpose: '补充材料', sourceId: target },
    };
    const prepare = async () => {
      const request = {
        libraryId: input.libraryId,
        requestId: randomUUID(),
        mode: 'refresh' as const,
        kinds: ['attachment' as const],
      };
      catalog.prepareFulltext(request, { kind: 'human', id: 'attachment-test' });
      await expect
        .poll(
          () =>
            catalog.fulltextJob({ libraryId: request.libraryId, requestId: request.requestId }).job
              .state,
        )
        .toBe('completed');
    };
    await prepare();
    const definition = {
      version: 1 as const,
      text: 'Independent material',
      kinds: ['attachment' as const],
    };
    const priorSearch = await catalog.searchFulltext({ libraryId: input.libraryId, definition });
    expect(priorSearch.groups[0]?.sourceId).toBe(entry.sourceId);
    const receipt = catalog.editAttachment(input);
    expect(receipt).toMatchObject({ state: 'committed', status: 'applied', metadataRevision: 2 });
    expect(catalog.editAttachment(input)).toEqual(receipt);
    expect(
      catalog.attachmentEditResult({ libraryId: input.libraryId, requestId: input.requestId })
        .outcome,
    ).toEqual(receipt);
    const found = await catalog.searchFulltext({ libraryId: input.libraryId, definition });
    expect(found.groups.map((group) => group.sourceId)).toEqual([target]);
    expect(found.groups[0]?.hits[0]).toMatchObject({
      title: input.changes.name,
      basis: before.materialVersionId,
    });
    await prepare();
    expect(
      (await catalog.searchFulltext({ libraryId: input.libraryId, definition })).groups[0]
        ?.sourceId,
    ).toBe(target);
    expect(await catalog.attachment(before.id)).toMatchObject({
      ...before,
      sourceId: target,
      name: input.changes.name,
      purpose: '补充材料',
      metadataRevision: 2,
    });
    expect((await catalog.attachments({ sourceId: entry.sourceId })).attachments).toHaveLength(0);
    expect((await catalog.attachments({ sourceId: target })).attachments.map((a) => a.id)).toEqual([
      before.id,
    ]);
    expect(await readFile(path, 'utf8')).toBe(bytes);
    expect(
      Buffer.from(
        (await catalog.readAttachment({ attachmentId: before.id })).base64,
        'base64',
      ).toString(),
    ).toBe(bytes);
    const corrected = await catalog.saveReadingRecord({
      recordId: reading.id,
      expectedRevision: reading.revision,
      attachmentId: before.id,
      materialVersionId: before.materialVersionId,
      kind: 'note',
      quote: '',
      body: 'Corrected reading',
    });
    expect(corrected.sourceId).toBe(entry.sourceId);
    expect(catalog.readingHistory({ recordId: reading.id }).records[0]?.sourceId).toBe(
      entry.sourceId,
    );
    expect(
      (
        await catalog.saveReadingRecord({
          recordId: randomUUID(),
          attachmentId: before.id,
          materialVersionId: before.materialVersionId,
          kind: 'note',
          quote: '',
          body: 'New reading',
        })
      ).sourceId,
    ).toBe(target);
    expect(
      catalog.editAttachment({ ...input, requestId: randomUUID(), changes: { name: 'stale' } }),
    ).toMatchObject({ state: 'rejected', error: { code: 'contentChanged' } });
    expect(() =>
      catalog.editAttachment({ ...input, changes: { name: 'different request' } }),
    ).toThrow();
    const current = await catalog.attachment(before.id);
    const revision = catalog.status().revision;
    expect(
      catalog.editAttachment({
        ...input,
        requestId: randomUUID(),
        expectedRevision: 2,
        changes: { name: current.name },
      }),
    ).toMatchObject({ state: 'committed', status: 'unchanged', metadataRevision: 2 });
    expect(catalog.status().revision).toBe(revision);
    expect(
      catalog.editAttachment({
        ...input,
        requestId: randomUUID(),
        expectedRevision: 2,
        changes: { sourceId: 'missing-parent' },
      }),
    ).toMatchObject({ state: 'rejected', error: { code: 'notFound' } });
    expect(() => catalog.editAttachment({ ...input, libraryId: 'another-library' })).toThrow();
    catalog.grant({ read: true, write: false, send: false, autoBackup: false });
    expect(() =>
      catalog.editAttachment({ ...input, requestId: randomUUID(), expectedRevision: 2 }),
    ).toThrow();
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const duplicate = catalog.importFiles({
      batchId: randomUUID(),
      sourceId: entry.sourceId,
      paths: [path],
      purpose: '正文',
      version: 'unspecified',
      origin: 'collision',
    });
    await expect.poll(() => catalog.batch({ batchId: duplicate.id }).batch.state).toBe('completed');
    const otherId = catalog.batch({ batchId: duplicate.id }).entries[0]?.attachmentId;
    assert(otherId);
    const other = await catalog.attachment(otherId);
    expect(
      catalog.editAttachment({
        ...input,
        requestId: randomUUID(),
        attachmentId: otherId,
        expectedRevision: 1,
        changes: { ...input.changes, name: 'Do not partially apply' },
      }),
    ).toMatchObject({ state: 'rejected', error: { code: 'contentChanged' } });
    expect(await catalog.attachment(otherId)).toEqual(other);
    const backup = await catalog.backup();
    const restored = await catalog.restore(backup.id, join(root, 'restored'));
    const copy = new LiteratureCatalog(restored.directory, () => {});
    try {
      await copy.initialize();
      copy.grant({ read: true, write: true, send: false, autoBackup: false });
      expect(copy.status().id).not.toBe(input.libraryId);
      expect(await copy.attachment(before.id)).toMatchObject({
        ...current,
        libraryId: copy.status().id,
      });
      expect(() =>
        copy.attachmentEditResult({ libraryId: copy.status().id, requestId: input.requestId }),
      ).toThrow();
    } finally {
      await copy.close();
    }
    const removal = await catalog.changeTrash(
      {
        libraryId: input.libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: entry.sourceId },
        expectedRevision: catalog.get(entry.sourceId).revision,
        action: 'trash',
      },
      { kind: 'human', id: 'test' },
    );
    assert(removal.state === 'committed');
    const purged = await catalog.changeTrash(
      {
        libraryId: input.libraryId,
        requestId: randomUUID(),
        target: removal.record.target,
        expectedRevision: removal.record.revision,
        action: 'purge',
      },
      { kind: 'human', id: 'test' },
    );
    expect(purged.state).toBe('committed');
    expect(catalog.readingRecord(reading.id).sourceId).toBe(entry.sourceId);
    expect(
      (await catalog.searchFulltext({ libraryId: input.libraryId, definition })).groups[0]
        ?.sourceId,
    ).toBe(target);
  } finally {
    await catalog.close();
  }
});

test('a reading saved during reparenting uses the current parent and purge retains only edit identity', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-attachment-lifecycle-'));
  const profile = join(root, 'profile');
  const catalog = new LiteratureCatalog(profile, () => {});
  const read = MaterialFiles.prototype.read;
  let release = () => {};
  try {
    await catalog.initialize();
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const path = join(root, 'linked.txt');
    await writeFile(path, 'Unchanged linked material');
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      purpose: 'body',
      storage: 'linked',
      version: 'unspecified',
      origin: 'lifecycle',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const item = catalog.batch({ batchId: batch.id }).entries[0];
    assert(item?.attachmentId && item.sourceId);
    const attachment = await catalog.attachment(item.attachmentId);
    const targetBatch = catalog.ingest({
      batchId: randomUUID(),
      json: JSON.stringify([{ title: 'Current parent' }]),
      version: 'unspecified',
      origin: 'lifecycle',
    });
    await expect
      .poll(() => catalog.batch({ batchId: targetBatch.id }).batch.state)
      .toBe('completed');
    const sourceId = catalog.batch({ batchId: targetBatch.id }).entries[0]?.sourceId;
    assert(sourceId);
    let entered = () => {};
    const started = new Promise<void>((yes) => {
      entered = yes;
    });
    const gate = new Promise<void>((yes) => {
      release = yes;
    });
    MaterialFiles.prototype.read = async function (...args) {
      const bytes = await read.apply(this, args);
      entered();
      await gate;
      return bytes;
    };
    const saving = catalog.saveReadingRecord({
      recordId: randomUUID(),
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
      kind: 'note',
      quote: '',
      body: 'Saved after move',
    });
    await started;
    const edit = {
      libraryId: catalog.status().id,
      requestId: randomUUID(),
      attachmentId: attachment.id,
      expectedRevision: 1,
      changes: { sourceId, name: 'private-display-to-purge', purpose: 'private-purpose-to-purge' },
    };
    expect(catalog.editAttachment(edit).state).toBe('committed');
    release();
    const reading = await saving;
    MaterialFiles.prototype.read = read;
    expect(reading.sourceId).toBe(sourceId);
    const actor = { kind: 'human', id: 'lifecycle-test' } as const;
    const trash = async (
      target: TrashTarget,
      expectedRevision: number,
      action: 'trash' | 'purge' | 'restore',
    ) => {
      const receipt = await catalog.changeTrash(
        {
          libraryId: catalog.status().id,
          requestId: randomUUID(),
          target,
          expectedRevision,
          action,
        },
        actor,
      );
      assert(receipt.state === 'committed', JSON.stringify(receipt));
      return receipt.record;
    };
    const old = await trash(
      { kind: 'source', id: item.sourceId },
      catalog.get(item.sourceId).revision,
      'trash',
    );
    await trash(old.target, old.revision, 'purge');
    expect(catalog.readingRecord(reading.id).sourceId).toBe(sourceId);
    expect((await catalog.attachment(attachment.id)).sourceId).toBe(sourceId);
    const currentParent = await trash(
      { kind: 'source', id: sourceId },
      catalog.get(sourceId).revision,
      'trash',
    );
    await expect(catalog.readAttachment({ attachmentId: attachment.id })).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    expect(
      catalog.editAttachment({ ...edit, requestId: randomUUID(), expectedRevision: 2 }).state,
    ).toBe('rejected');
    await trash(currentParent.target, currentParent.revision, 'restore');
    await rename(path, join(root, 'moved.txt'));
    expect(
      catalog.editAttachment({
        ...edit,
        requestId: randomUUID(),
        expectedRevision: 2,
        changes: { name: 'private-display-to-purge' },
      }).state,
    ).toBe('committed');
    expect((await catalog.attachment(attachment.id)).state).toBe('missing');
    const dead = await trash({ kind: 'attachment', id: attachment.id }, 0, 'trash');
    expect(
      catalog.editAttachment({ ...edit, requestId: randomUUID(), expectedRevision: 2 }).state,
    ).toBe('rejected');
    const duplicate = catalog.importFiles({
      batchId: randomUUID(),
      paths: [join(root, 'moved.txt')],
      sourceId,
      purpose: edit.changes.purpose,
      storage: 'linked',
      version: 'unspecified',
      origin: 'restore-collision',
    });
    await expect.poll(() => catalog.batch({ batchId: duplicate.id }).batch.state).toBe('completed');
    expect(
      (
        await catalog.changeTrash(
          {
            libraryId: catalog.status().id,
            requestId: randomUUID(),
            target: dead.target,
            expectedRevision: dead.revision,
            action: 'restore',
          },
          actor,
        )
      ).state,
    ).toBe('rejected');
    await trash(dead.target, dead.revision, 'purge');
    expect(catalog.editAttachment(edit)).toMatchObject({ state: 'committed', metadataRevision: 2 });
    const require = createRequire(new URL('../../packages/library/package.json', import.meta.url));
    const Database = require('better-sqlite3');
    const db = new Database(join(profile, 'library', 'library.sqlite'), { readonly: true });
    try {
      const stored = db
        .prepare("SELECT request,requestHash FROM record_operations WHERE kind='attachment-edit'")
        .all();
      expect(JSON.stringify(stored)).not.toContain('private-display-to-purge');
      expect(JSON.stringify(stored)).not.toContain('private-purpose-to-purge');
      expect(stored.every((row: { requestHash: string }) => !!row.requestHash)).toBe(true);
    } finally {
      db.close();
    }
  } finally {
    release();
    MaterialFiles.prototype.read = read;
    await catalog.close();
  }
});
