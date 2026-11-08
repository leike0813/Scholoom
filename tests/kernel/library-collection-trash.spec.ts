import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import type { LibraryInputs } from '../../packages/protocol/dist/library.js';

const actor = { kind: 'human', id: 'collection-lifecycle-test' } as const;
const Database = createRequire(new URL('../../packages/library/package.json', import.meta.url))(
  'better-sqlite3',
);
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-collection-trash-'));
  const catalog = new LiteratureCatalog(root, () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  const parent = catalog.saveCollection({ name: 'Parent' });
  const child = catalog.saveCollection({ name: 'Child', parentId: parent.id });
  const other = catalog.saveCollection({ name: 'Other' });
  const batch = catalog.ingest({
    batchId: randomUUID(),
    json: JSON.stringify({ title: 'Shared paper' }),
    version: 'published',
    origin: 'collection-fixture',
    collectionIds: [child.id, other.id],
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const sourceId = catalog.batch({ batchId: batch.id }).entries[0]?.sourceId;
  if (!sourceId) throw new Error('Missing fixture source');
  const libraryId = catalog.status().id;
  const input = (
    action: 'trash' | 'restore' | 'purge',
    revision: number,
    deleteItems?: boolean,
  ): LibraryInputs['library.changeTrash'] => ({
    libraryId,
    requestId: randomUUID(),
    target: { kind: 'collection', id: parent.id },
    action,
    expectedRevision: revision,
    expectedLibraryRevision: catalog.status().revision,
    ...(deleteItems === undefined ? {} : { deleteItems }),
  });
  return { root, catalog, parent, child, other, sourceId, libraryId, input };
}

test('collection trash preserves hidden membership through ordinary edits; purge protects later work', async () => {
  const f = await fixture();
  const { catalog, parent, child, other, sourceId, libraryId, input, root } = f;
  try {
    const original = catalog.get(sourceId);
    const attachmentPath = join(root, 'body.txt');
    await writeFile(attachmentPath, 'Surviving material');
    const imported = catalog.importFiles({
      batchId: randomUUID(),
      paths: [attachmentPath],
      sourceId,
      storage: 'managed',
      purpose: 'body',
      origin: 'fixture',
      version: 'published',
    });
    await expect.poll(() => catalog.batch({ batchId: imported.id }).batch.state).toBe('completed');
    const attachment = (await catalog.attachments({ sourceId })).attachments[0];
    if (!attachment) throw new Error('Missing fixture attachment');
    const request = input('trash', 1);
    const receipt = await catalog.changeTrash(request, actor);
    expect(receipt).toMatchObject({
      state: 'committed',
      record: { revision: 2, state: 'trashed' },
    });
    expect(await catalog.changeTrash(request, actor)).toEqual(receipt);
    expect(catalog.collections({}).collections.map((row) => row.id)).toEqual([other.id]);
    for (const id of [parent.id, child.id])
      expect(() => catalog.collection({ libraryId, collectionId: id })).toThrow(
        expect.objectContaining({ code: 'objectDeleted' }),
      );
    expect(catalog.get(sourceId)).toMatchObject({
      revision: original.revision + 1,
      collectionIds: [other.id],
    });
    expect(() => catalog.list({ collectionId: child.id })).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
    const source = catalog.get(sourceId);
    catalog.update({
      sourceId,
      revision: source.revision,
      metadata: { ...source.metadata, title: 'Edited while hidden' },
      tags: ['new'],
      collectionIds: source.collectionIds,
      relatedIds: source.relatedIds,
    });
    const organized = catalog.organize({
      libraryId,
      requestId: randomUUID(),
      changes: [
        {
          sourceId,
          revision: catalog.get(sourceId).revision,
          collectionIds: [],
          tags: ['organized'],
        },
      ],
    });
    expect(organized.state).toBe('committed');
    expect(catalog.get(sourceId).collectionIds).toEqual([]);
    const staleDraft = catalog.get(sourceId);
    expect(await catalog.changeTrash(input('restore', 2), actor)).toMatchObject({
      state: 'committed',
    });
    expect(catalog.collection({ libraryId, collectionId: child.id })).toMatchObject({
      parentId: parent.id,
    });
    expect(catalog.get(sourceId)).toMatchObject({
      metadata: { title: 'Edited while hidden' },
      tags: ['organized'],
      collectionIds: [child.id],
    });
    expect(() =>
      catalog.update({
        sourceId,
        revision: staleDraft.revision,
        metadata: staleDraft.metadata,
        collectionIds: staleDraft.collectionIds,
        tags: staleDraft.tags,
        relatedIds: staleDraft.relatedIds,
      }),
    ).toThrow(expect.objectContaining({ code: 'contentChanged' }));
    expect(await catalog.changeTrash(input('trash', 3), actor)).toMatchObject({
      state: 'committed',
    });
    const beforePurge = catalog.get(sourceId);
    const purge = input('purge', 4);
    expect(await catalog.changeTrash(purge, actor)).toMatchObject({
      state: 'committed',
      record: { state: 'purged' },
    });
    expect(catalog.get(sourceId)).toMatchObject({
      collectionIds: [],
      revision: beforePurge.revision + 1,
    });
    expect((await catalog.readAttachment({ attachmentId: attachment.id })).base64).toBe(
      Buffer.from('Surviving material').toString('base64'),
    );
    expect(catalog.trashResult({ libraryId, requestId: purge.requestId }).outcome).toMatchObject({
      state: 'committed',
    });
    expect(await catalog.changeTrash(request, actor)).toEqual(receipt);
    expect(catalog.get(sourceId).collectionIds).toEqual([]);
    expect(() => catalog.collection({ libraryId, collectionId: child.id })).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
    expect(
      catalog.organizationEdit({ libraryId, editRequestId: organized.requestId }).eligibility
        .eligible,
    ).toBe(false);
  } finally {
    await catalog.close();
  }
});

test('collection and item trash affects other collections, keeps separate recovery and rejects changed confirmation scope', async () => {
  const { catalog, parent, child, other, sourceId, libraryId, input } = await fixture();
  try {
    const stale = input('trash', 1, true);
    catalog.saveCollection({ name: 'Later', parentId: parent.id });
    expect(await catalog.changeTrash(stale, actor)).toMatchObject({
      state: 'rejected',
      error: { code: 'contentChanged' },
    });
    expect(catalog.get(sourceId).collectionIds).toContain(other.id);
    expect(await catalog.changeTrash(input('trash', 1, true), actor)).toMatchObject({
      state: 'committed',
    });
    expect(catalog.list({ collectionId: other.id }).sources).toEqual([]);
    expect(() => catalog.get(sourceId)).toThrow(expect.objectContaining({ code: 'objectDeleted' }));
    expect(await catalog.changeTrash(input('restore', 2), actor)).toMatchObject({
      state: 'committed',
    });
    expect(() => catalog.get(sourceId)).toThrow(expect.objectContaining({ code: 'objectDeleted' }));
    const record = catalog.trashHistory({ libraryId, target: { kind: 'source', id: sourceId } })
      .records[0];
    if (!record) throw new Error('Missing source deletion');
    expect(
      await catalog.changeTrash(
        {
          libraryId,
          requestId: randomUUID(),
          target: record.target,
          expectedRevision: record.revision,
          action: 'restore',
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect(catalog.get(sourceId).collectionIds).toEqual([child.id, other.id]);
    catalog.grant({ read: true, write: false, send: false, autoBackup: false });
    await expect(catalog.changeTrash(input('trash', 3), actor)).rejects.toMatchObject({
      code: 'permissionDenied',
    });
    expect(catalog.collection({ libraryId, collectionId: parent.id }).revision).toBe(3);
  } finally {
    await catalog.close();
  }
});

test('collection deletion facts and saved search identity survive restart and independent backup without claiming old requests', async () => {
  const { catalog, root, parent, child, sourceId, libraryId, input } = await fixture();
  let reopened: LiteratureCatalog | undefined;
  let copy: LiteratureCatalog | undefined;
  try {
    const searchId = randomUUID();
    const definition = {
      version: 1 as const,
      where: { field: 'collectionId' as const, operator: 'has' as const, value: child.id },
    };
    catalog.saveSearch(
      {
        libraryId,
        requestId: randomUUID(),
        searchId,
        expectedRevision: 0,
        name: 'Original collection',
        definition,
      },
      actor,
    );
    const request = input('trash', 1);
    expect(await catalog.changeTrash(request, actor)).toMatchObject({ state: 'committed' });
    expect(catalog.savedSearch({ libraryId, searchId }).definition).toEqual(definition);
    expect(() => catalog.search({ libraryId, definition })).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
    const source = catalog.get(sourceId);
    expect(
      catalog.organize({
        libraryId,
        requestId: randomUUID(),
        changes: [{ sourceId, revision: source.revision, collectionIds: [child.id] }],
      }),
    ).toMatchObject({ state: 'rejected' });
    expect(() => catalog.saveCollection({ name: 'Invalid parent', parentId: child.id })).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
    const backup = await catalog.backup();
    const destination = `${root}-copy`;
    await catalog.restore(backup.id, destination);
    copy = new LiteratureCatalog(destination, () => {});
    await copy.initialize();
    const copiedId = copy.status().id;
    expect(copy.status()).toMatchObject({ write: false, send: false });
    copy.grant({ read: true, write: true, send: false, autoBackup: false });
    await expect(
      copy.changeTrash({ ...request, libraryId: copiedId }, actor),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
    expect(
      await copy.changeTrash(
        {
          libraryId: copiedId,
          requestId: randomUUID(),
          target: request.target,
          action: 'restore',
          expectedRevision: 2,
          expectedLibraryRevision: copy.status().revision,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect(copy.search({ libraryId: copiedId, definition }).sources.map((row) => row.id)).toEqual([
      sourceId,
    ]);
    expect(() => catalog.collection({ libraryId, collectionId: parent.id })).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
    await catalog.close();
    reopened = new LiteratureCatalog(root, () => {});
    await reopened.initialize();
    expect(reopened.trashResult({ libraryId, requestId: request.requestId }).outcome).toMatchObject(
      { state: 'committed' },
    );
    expect(
      await reopened.changeTrash(
        {
          libraryId,
          requestId: randomUUID(),
          target: request.target,
          action: 'restore',
          expectedRevision: 2,
          expectedLibraryRevision: reopened.status().revision,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect(reopened.search({ libraryId, definition }).sources.map((row) => row.id)).toEqual([
      sourceId,
    ]);
  } finally {
    await copy?.close();
    await reopened?.close();
    await catalog.close();
  }
});

test('saved unfiled search follows collection restore and purge while hidden material survives', async () => {
  const { catalog, root, parent, other, libraryId } = await fixture();
  let reopened: LiteratureCatalog | undefined;
  try {
    const batch = catalog.ingest({
      batchId: randomUUID(),
      json: JSON.stringify([
        { title: 'No collection' },
        { title: 'Hidden only' },
        { title: 'Mixed membership' },
      ]),
      version: 'published',
      origin: 'unfiled-lifecycle',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const sourceByTitle = (activeCatalog: LiteratureCatalog, title: string) => {
      const source = activeCatalog
        .list({ limit: 100 })
        .sources.find((item) => item.metadata.title === title);
      if (!source) throw new Error(`Missing fixture source: ${title}`);
      return source;
    };
    const hiddenOnly = sourceByTitle(catalog, 'Hidden only');
    const mixed = sourceByTitle(catalog, 'Mixed membership');
    catalog.update({
      sourceId: hiddenOnly.id,
      revision: hiddenOnly.revision,
      metadata: hiddenOnly.metadata,
      tags: hiddenOnly.tags,
      relatedIds: hiddenOnly.relatedIds,
      collectionIds: [parent.id],
    });
    catalog.update({
      sourceId: mixed.id,
      revision: mixed.revision,
      metadata: mixed.metadata,
      tags: mixed.tags,
      relatedIds: mixed.relatedIds,
      collectionIds: [parent.id, other.id],
    });

    const attachmentPath = join(root, 'hidden-only.txt');
    await writeFile(attachmentPath, 'Hidden collection material');
    const imported = catalog.importFiles({
      batchId: randomUUID(),
      paths: [attachmentPath],
      sourceId: hiddenOnly.id,
      storage: 'managed',
      purpose: 'body',
      origin: 'fixture',
      version: 'published',
    });
    await expect.poll(() => catalog.batch({ batchId: imported.id }).batch.state).toBe('completed');
    const attachment = (await catalog.attachments({ sourceId: hiddenOnly.id })).attachments[0];
    if (!attachment) throw new Error('Missing hidden source attachment');

    const definition = (value: boolean) => ({
      version: 1 as const,
      where: { field: 'collectionId' as const, operator: 'exists' as const, value },
      sort: { field: 'title' as const, direction: 'asc' as const },
    });
    const titles = (activeCatalog: LiteratureCatalog, value: boolean) =>
      new Set(
        activeCatalog
          .search({ libraryId, definition: definition(value), limit: 100 })
          .sources.map((source) => source.metadata.title),
      );
    const request = (
      activeCatalog: LiteratureCatalog,
      action: 'trash' | 'restore' | 'purge',
      revision: number,
    ): LibraryInputs['library.changeTrash'] => ({
      libraryId,
      requestId: randomUUID(),
      target: { kind: 'collection', id: parent.id },
      action,
      expectedRevision: revision,
      expectedLibraryRevision: activeCatalog.status().revision,
    });
    const hasParent = {
      version: 1 as const,
      where: { field: 'collectionId' as const, operator: 'has' as const, value: parent.id },
    };

    expect(titles(catalog, false)).toEqual(new Set(['No collection']));
    expect(titles(catalog, true)).toEqual(
      new Set(['Hidden only', 'Mixed membership', 'Shared paper']),
    );
    expect(
      new Set(
        catalog
          .search({ libraryId, definition: hasParent })
          .sources.map((row) => row.metadata.title),
      ),
    ).toEqual(new Set(['Hidden only', 'Mixed membership']));
    expect(() =>
      catalog.search({
        libraryId,
        definition: { ...hasParent, where: { ...hasParent.where, value: randomUUID() } },
      }),
    ).toThrow(expect.objectContaining({ code: 'notFound' }));

    expect(await catalog.changeTrash(request(catalog, 'trash', 1), actor)).toMatchObject({
      state: 'committed',
      record: { revision: 2 },
    });
    expect(titles(catalog, false)).toEqual(new Set(['No collection', 'Hidden only']));
    expect(titles(catalog, true)).toEqual(new Set(['Mixed membership', 'Shared paper']));
    expect(catalog.get(hiddenOnly.id).collectionIds).toEqual([]);
    expect(() => catalog.search({ libraryId, definition: hasParent })).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
    expect((await catalog.readAttachment({ attachmentId: attachment.id })).base64).toBe(
      Buffer.from('Hidden collection material').toString('base64'),
    );

    const searchId = randomUUID();
    expect(
      catalog.saveSearch(
        {
          libraryId,
          requestId: randomUUID(),
          searchId,
          expectedRevision: 0,
          name: 'Unfiled records',
          definition: definition(false),
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed', revision: 1 });
    await catalog.close();
    const restarted = new LiteratureCatalog(root, () => {});
    reopened = restarted;
    await restarted.initialize();
    restarted.grant({ read: true, write: true, send: false, autoBackup: false });
    const saved = restarted.savedSearch({ libraryId, searchId });
    expect(saved.definition).toEqual(definition(false));
    const savedTitles = () =>
      new Set(
        restarted
          .search({ libraryId, definition: saved.definition, limit: 100 })
          .sources.map((source) => source.metadata.title),
      );
    expect(savedTitles()).toEqual(new Set(['No collection', 'Hidden only']));

    expect(await restarted.changeTrash(request(restarted, 'restore', 2), actor)).toMatchObject({
      state: 'committed',
      record: { revision: 3 },
    });
    expect(savedTitles()).toEqual(new Set(['No collection']));
    expect(restarted.get(hiddenOnly.id).collectionIds).toEqual([parent.id]);
    expect((await restarted.readAttachment({ attachmentId: attachment.id })).base64).toBe(
      Buffer.from('Hidden collection material').toString('base64'),
    );

    expect(await restarted.changeTrash(request(restarted, 'trash', 3), actor)).toMatchObject({
      state: 'committed',
      record: { revision: 4 },
    });
    expect(await restarted.changeTrash(request(restarted, 'purge', 4), actor)).toMatchObject({
      state: 'committed',
      record: { state: 'purged' },
    });
    expect(savedTitles()).toEqual(new Set(['No collection', 'Hidden only']));
    expect(restarted.get(hiddenOnly.id).collectionIds).toEqual([]);
    expect((await restarted.readAttachment({ attachmentId: attachment.id })).base64).toBe(
      Buffer.from('Hidden collection material').toString('base64'),
    );
  } finally {
    await reopened?.close();
    await catalog.close();
  }
});

test('restoration protects trashed ancestors and explicit item trash includes previously trashed subcollections', async () => {
  const { catalog, parent, child, sourceId, libraryId, input } = await fixture();
  try {
    expect(await catalog.changeTrash(input('trash', 1), actor)).toMatchObject({
      state: 'committed',
    });
    expect(
      await catalog.changeTrash(
        { ...input('restore', 2), target: { kind: 'collection', id: child.id } },
        actor,
      ),
    ).toMatchObject({ state: 'rejected', error: { code: 'objectDeleted' } });
    expect(await catalog.changeTrash(input('restore', 2), actor)).toMatchObject({
      state: 'committed',
    });
    expect(
      await catalog.changeTrash(
        { ...input('trash', 3), target: { kind: 'collection', id: child.id } },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect(catalog.get(sourceId).collectionIds).not.toContain(child.id);
    expect(await catalog.changeTrash(input('trash', 3, true), actor)).toMatchObject({
      state: 'committed',
    });
    expect(() => catalog.get(sourceId)).toThrow(expect.objectContaining({ code: 'objectDeleted' }));
    expect(
      catalog.trashHistory({ libraryId, target: { kind: 'source', id: sourceId } }).records[0],
    ).toMatchObject({ state: 'trashed', actor });
    expect(() => catalog.collection({ libraryId, collectionId: parent.id })).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
  } finally {
    await catalog.close();
  }
});

test('collection tree operations roll back on a later write failure and reject incomplete oversized trees', async () => {
  const { catalog, root, parent, child, sourceId, libraryId, input } = await fixture();
  const db = new Database(join(root, 'library', 'library.sqlite'));
  try {
    const before = catalog.get(sourceId);
    const request = input('trash', 1, true);
    db.exec(
      "CREATE TRIGGER reject_member BEFORE UPDATE ON sources BEGIN SELECT RAISE(ABORT, 'fixture failure'); END",
    );
    await expect(catalog.changeTrash(request, actor)).rejects.toThrow();
    expect(catalog.collection({ libraryId, collectionId: parent.id }).revision).toBe(1);
    expect(catalog.collection({ libraryId, collectionId: child.id }).revision).toBe(1);
    expect(catalog.get(sourceId)).toEqual(before);
    expect(catalog.trashHistory({ libraryId, target: request.target }).records).toEqual([]);
    expect(catalog.trashResult({ libraryId, requestId: request.requestId }).outcome.state).toBe(
      'notFound',
    );
    db.exec('DROP TRIGGER reject_member');
    const insert = db.prepare('INSERT INTO collections(id,value) VALUES(?,?)');
    db.transaction(() => {
      for (let i = 0; i < 1000; i++) {
        const id = randomUUID();
        insert.run(
          id,
          JSON.stringify({ id, name: 'Bounded child', revision: 1, parentId: parent.id }),
        );
      }
    })();
    expect(await catalog.changeTrash(input('trash', 1), actor)).toMatchObject({
      state: 'rejected',
      error: { code: 'resourceLimit' },
    });
    expect(catalog.collection({ libraryId, collectionId: parent.id }).revision).toBe(1);
    expect(catalog.get(sourceId)).toEqual(before);
  } finally {
    db.close();
    await catalog.close();
  }
});

test('purge refuses an inconsistent tree containing an active descendant without removing surviving relationships', async () => {
  const { catalog, root, parent, child, sourceId, libraryId, input } = await fixture();
  const db = new Database(join(root, 'library', 'library.sqlite'));
  try {
    expect(await catalog.changeTrash(input('trash', 1), actor)).toMatchObject({
      state: 'committed',
    });
    // A persisted inconsistent lifecycle is a fixture, not an allowed restore operation.
    db.prepare(
      "UPDATE trash_objects SET state='active', value=json_set(value,'$.state','active') WHERE key=?",
    ).run(`collection:${child.id}`);
    const before = catalog.get(sourceId);
    expect(await catalog.changeTrash(input('purge', 2), actor)).toMatchObject({
      state: 'rejected',
      error: { code: 'contentChanged' },
    });
    expect(catalog.collection({ libraryId, collectionId: child.id }).parentId).toBe(parent.id);
    expect(catalog.get(sourceId)).toEqual(before);
    expect(
      catalog.trashHistory({ libraryId, target: { kind: 'collection', id: parent.id } }).records[0]
        ?.state,
    ).toBe('trashed');
  } finally {
    db.close();
    await catalog.close();
  }
});
