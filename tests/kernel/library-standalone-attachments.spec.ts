import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ManualApplication } from '../../apps/kernel/dist/manual.js';
import { LiteratureCatalog, MaterialFiles } from '../../packages/library/dist/node.js';
import { MaterialReading } from '../../packages/material-reading/dist/material-reading.js';

test('standalone material keeps identity, historical empty parent and current fulltext grouping', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-standalone-'));
  const catalog = new LiteratureCatalog(
    join(root, 'profile'),
    () => {},
    undefined,
    new MaterialReading(),
  );
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  try {
    const path = join(root, 'evidence.html');
    const bytes = '<p>独立附件观察：42 samples</p>';
    await writeFile(path, bytes);
    const collection = catalog.saveCollection({ name: 'Evidence' });
    const input = {
      batchId: randomUUID(),
      paths: [path],
      sourceId: null,
      purpose: 'body',
      version: 'unspecified',
      origin: 'fixture',
      collectionIds: [collection.id],
    };
    catalog.importFiles(input);
    await expect
      .poll(() => catalog.batch({ batchId: input.batchId }).batch.state)
      .toBe('completed');
    expect(catalog.importFiles(input).id).toBe(input.batchId);
    expect(catalog.list({}).sources).toHaveLength(0);
    const before = (await catalog.attachments({ sourceId: null })).attachments[0];
    assert(before);
    const libraryId = catalog.status().id;
    expect(before).toMatchObject({ sourceId: null, libraryId, collectionIds: [collection.id] });
    const record = await catalog.saveReadingRecord({
      recordId: randomUUID(),
      attachmentId: before.id,
      materialVersionId: before.materialVersionId,
      kind: 'note',
      quote: '',
      body: 'before attachment',
    });
    expect(record.sourceId).toBeNull();
    const jobId = randomUUID();
    catalog.prepareFulltext(
      { libraryId, requestId: jobId, mode: 'refresh', kinds: ['attachment'] },
      { kind: 'human', id: 'fixture' },
    );
    await expect
      .poll(() => catalog.fulltextJob({ libraryId, requestId: jobId }).job.state)
      .toBe('completed');
    const definition = { version: 1 as const, text: '独立附件', kinds: ['attachment' as const] };
    const found = await catalog.searchFulltext({ libraryId, definition });
    expect(found.groups[0]?.key).toBe(`attachment:${before.id}`);
    expect(found.groups[0]?.hits[0]?.ref).toMatchObject({ libraryId, attachmentId: before.id });
    const batch = catalog.ingest({
      batchId: randomUUID(),
      json: JSON.stringify({ title: 'Parent' }),
      version: 'unspecified',
      origin: 'fixture',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const sourceId = catalog.batch({ batchId: batch.id }).entries[0]?.sourceId;
    assert(sourceId);
    const move = {
      libraryId,
      requestId: randomUUID(),
      attachmentId: before.id,
      expectedRevision: before.metadataRevision,
      changes: { sourceId },
    };
    const receipt = catalog.editAttachment(move);
    expect(receipt).toMatchObject({ state: 'committed', status: 'applied' });
    expect(catalog.editAttachment(move)).toEqual(receipt);
    expect(catalog.get(sourceId).collectionIds).toEqual([collection.id]);
    expect((await catalog.attachments({ sourceId: null })).attachments).toHaveLength(0);
    expect((await catalog.searchFulltext({ libraryId, definition })).groups[0]?.sourceId).toBe(
      sourceId,
    );
    const corrected = await catalog.saveReadingRecord({
      recordId: record.id,
      expectedRevision: record.revision,
      attachmentId: before.id,
      materialVersionId: before.materialVersionId,
      kind: 'note',
      quote: '',
      body: 'after attachment',
    });
    expect(corrected.sourceId).toBeNull();
    const fresh = await catalog.saveReadingRecord({
      recordId: randomUUID(),
      attachmentId: before.id,
      materialVersionId: before.materialVersionId,
      kind: 'note',
      quote: '',
      body: 'new record',
    });
    expect(fresh.sourceId).toBe(sourceId);
    const current = await catalog.attachment(before.id);
    expect(
      catalog.editAttachment({
        ...move,
        requestId: randomUUID(),
        expectedRevision: current.metadataRevision,
        changes: { sourceId: null },
      }),
    ).toMatchObject({ state: 'committed' });
    expect(await catalog.attachment(before.id)).toMatchObject({
      id: before.id,
      sourceId: null,
      materialVersionId: before.materialVersionId,
      collectionIds: [collection.id],
    });
    expect((await catalog.searchFulltext({ libraryId, definition })).groups[0]?.key).toBe(
      `attachment:${before.id}`,
    );
    expect(await readFile(path, 'utf8')).toBe(bytes);
    expect(catalog.get(sourceId).metadata.title).toBe('Parent');
    const backup = await catalog.backup();
    const restored = await catalog.restore(backup.id, join(root, 'restored'));
    const copy = new ManualApplication(restored.directory);
    await copy.initialize();
    try {
      const locator = {
        source: 'library' as const,
        libraryId,
        attachmentId: before.id,
        materialVersionId: before.materialVersionId,
      };
      await expect(copy.call('resources.describe', { locator })).rejects.toMatchObject({
        code: 'instanceMismatch',
      });
      const ownId = (await copy.call('library.status', {})).id;
      expect(await copy.call('library.attachment', { attachmentId: before.id })).toMatchObject({
        sourceId: null,
        libraryId: ownId,
      });
      expect(
        await copy.call('resources.describe', { locator: { ...locator, libraryId: ownId } }),
      ).toMatchObject({ capabilities: { read: true } });
    } finally {
      await copy.close();
    }
  } finally {
    await catalog.close();
  }
});

test('standalone publication rechecks removed collections and detachment copies only active memberships', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-standalone-members-'));
  const catalog = new LiteratureCatalog(join(root, 'profile'), () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  const actor = { kind: 'human', id: 'fixture' } as const;
  const capture = MaterialFiles.prototype.capture;
  let release = () => {};
  let entered = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  try {
    const path = join(root, 'body.txt');
    await writeFile(path, 'same material');
    const collection = catalog.saveCollection({ name: 'Removed during import' });
    const libraryId = catalog.status().id;
    const change = (id: string, action: 'trash' | 'purge' | 'restore', revision: number) =>
      catalog.changeTrash(
        {
          libraryId,
          requestId: randomUUID(),
          target: { kind: 'collection', id },
          action,
          expectedRevision: revision,
          expectedLibraryRevision: catalog.status().revision,
        },
        actor,
      );
    MaterialFiles.prototype.capture = async function (...args) {
      const result = await capture.apply(this, args);
      entered();
      await gate;
      return result;
    };
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      sourceId: null,
      collectionIds: [collection.id],
      purpose: 'body',
      origin: 'fixture',
      version: 'unspecified',
    });
    await ready;
    expect(await change(collection.id, 'trash', 1)).toMatchObject({ state: 'committed' });
    expect(await change(collection.id, 'purge', 2)).toMatchObject({ state: 'committed' });
    release();
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    expect(catalog.batch({ batchId: batch.id }).entries[0]).toMatchObject({ state: 'failed' });
    expect((await catalog.attachments({ sourceId: null })).attachments).toHaveLength(0);
    MaterialFiles.prototype.capture = capture;
    const active = catalog.saveCollection({ name: 'Visible' });
    const hidden = catalog.saveCollection({ name: 'Recycled' });
    const imported = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      collectionIds: [active.id, hidden.id],
      purpose: 'body',
      origin: 'fixture',
      version: 'unspecified',
    });
    await expect.poll(() => catalog.batch({ batchId: imported.id }).batch.state).toBe('completed');
    const attachmentId = catalog.batch({ batchId: imported.id }).entries[0]?.attachmentId;
    assert(attachmentId);
    expect(await change(hidden.id, 'trash', 1)).toMatchObject({ state: 'committed' });
    const before = await catalog.attachment(attachmentId);
    expect(
      catalog.editAttachment({
        libraryId,
        requestId: randomUUID(),
        attachmentId,
        expectedRevision: before.metadataRevision,
        changes: { sourceId: null },
      }),
    ).toMatchObject({ state: 'committed' });
    expect((await catalog.attachment(attachmentId)).collectionIds).toEqual([active.id]);
    expect(await change(hidden.id, 'restore', 2)).toMatchObject({ state: 'committed' });
    expect((await catalog.attachment(attachmentId)).collectionIds).toEqual([active.id]);
  } finally {
    release();
    MaterialFiles.prototype.capture = capture;
    await catalog.close();
  }
});

test('independent imports do not merge, and collection trash preserves and finally clears their membership', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-standalone-trash-'));
  const catalog = new LiteratureCatalog(root, () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  try {
    const path = join(root, 'evidence.txt');
    await writeFile(path, 'unchanged bytes');
    const collection = catalog.saveCollection({ name: 'Folder' });
    for (let i = 0; i < 2; i++) {
      const batch = catalog.importFiles({
        batchId: randomUUID(),
        paths: [path],
        sourceId: null,
        storage: 'linked',
        purpose: 'body',
        version: 'unspecified',
        origin: 'fixture',
        collectionIds: [collection.id],
      });
      await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    }
    const items = (await catalog.attachments({ sourceId: null })).attachments;
    const first = items[0];
    assert(first);
    expect(new Set(items.map((v) => v.id)).size).toBe(2);
    const libraryId = catalog.status().id;
    const action = (kind: 'trash' | 'restore' | 'purge', revision: number, deleteItems = false) =>
      catalog.changeTrash(
        {
          libraryId,
          requestId: randomUUID(),
          target: { kind: 'collection', id: collection.id },
          action: kind,
          expectedRevision: revision,
          expectedLibraryRevision: catalog.status().revision,
          ...(deleteItems ? { deleteItems } : {}),
        },
        { kind: 'human', id: 'fixture' },
      );
    expect(await action('trash', 1)).toMatchObject({ state: 'committed' });
    expect(
      (await catalog.attachments({ sourceId: null })).attachments.every(
        (v) => v.collectionIds?.length === 0,
      ),
    ).toBe(true);
    expect(await action('restore', 2)).toMatchObject({ state: 'committed' });
    expect((await catalog.attachment(first.id)).collectionIds).toEqual([collection.id]);
    expect(await action('trash', 3, true)).toMatchObject({ state: 'committed' });
    expect((await catalog.attachments({ sourceId: null })).attachments).toHaveLength(0);
    expect(await action('restore', 4)).toMatchObject({ state: 'committed' });
    for (const item of items) {
      expect(
        await catalog.changeTrash(
          {
            libraryId,
            requestId: randomUUID(),
            target: { kind: 'attachment', id: item.id },
            action: 'restore',
            expectedRevision: 1,
          },
          { kind: 'human', id: 'fixture' },
        ),
      ).toMatchObject({ state: 'committed' });
    }
    expect(await action('trash', 5)).toMatchObject({ state: 'committed' });
    expect(await action('purge', 6)).toMatchObject({ state: 'committed' });
    expect((await catalog.attachments({ sourceId: null })).attachments).toHaveLength(2);
    expect((await catalog.attachment(first.id)).collectionIds).toEqual([]);
    expect(await readFile(path, 'utf8')).toBe('unchanged bytes');
  } finally {
    await catalog.close();
  }
});
