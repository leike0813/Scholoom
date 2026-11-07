import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import { collectionLimits, validateLibrary } from '../../packages/protocol/dist/library.js';

const Database = createRequire(new URL('../../packages/library/package.json', import.meta.url))(
  'better-sqlite3',
);

const actor = { kind: 'human' as const, id: 'collection-editor' };

test('collection edits keep identities, reject stale structure and retain original request results', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-collection-edit-'));
  const catalog = new LiteratureCatalog(root, () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  try {
    const libraryId = catalog.status().id;
    const original = catalog.saveCollection({ name: 'Original' });
    const target = catalog.saveCollection({ name: 'Target' });
    const child = catalog.saveCollection({ name: 'Child', parentId: original.id });
    const input = {
      libraryId,
      requestId: randomUUID(),
      collectionId: original.id,
      expectedRevision: 1,
      changes: { name: ' Renamed ', parentId: target.id },
    };
    const receipt = catalog.editCollection(input, actor);
    expect(receipt).toMatchObject({
      state: 'committed',
      status: 'applied',
      revision: 2,
      before: { id: original.id, name: 'Original', revision: 1 },
      after: { id: original.id, name: 'Renamed', parentId: target.id, revision: 2 },
      actor,
    });
    expect(catalog.editCollection(input, actor)).toEqual(receipt);
    expect(catalog.collectionEditResult({ libraryId, requestId: input.requestId }).outcome).toEqual(
      receipt,
    );
    expect(catalog.collection({ libraryId, collectionId: child.id })).toEqual(child);
    expect(
      catalog.editCollection(
        { ...input, requestId: randomUUID(), changes: { name: 'Renamed' } },
        actor,
      ),
    ).toMatchObject({ state: 'rejected', error: { code: 'contentChanged' } });
    const revision = catalog.status().revision;
    expect(
      catalog.editCollection(
        { ...input, requestId: randomUUID(), expectedRevision: 2, changes: { name: 'Renamed' } },
        actor,
      ),
    ).toMatchObject({ state: 'committed', status: 'unchanged', revision: 2 });
    expect(catalog.status().revision).toBe(revision);
    expect(
      catalog.editCollection(
        {
          ...input,
          requestId: randomUUID(),
          expectedRevision: 2,
          changes: { name: 'Do not apply', parentId: child.id },
        },
        actor,
      ),
    ).toMatchObject({ state: 'rejected', error: { code: 'invalidRequest' } });
    expect(catalog.collection({ libraryId, collectionId: original.id }).name).toBe('Renamed');
    const back = catalog.editCollection(
      { ...input, requestId: randomUUID(), expectedRevision: 2, changes: { parentId: null } },
      actor,
    );
    expect(back).toMatchObject({ state: 'committed', revision: 3 });
    expect(catalog.collection({ libraryId, collectionId: original.id })).toEqual({
      id: original.id,
      name: 'Renamed',
      revision: 3,
    });
    expect(() =>
      catalog.editCollection({ ...input, changes: { name: 'another' } }, actor),
    ).toThrow();
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('collection validation, authorization, depth and database failures preserve the original structure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-collection-protection-'));
  const catalog = new LiteratureCatalog(root, () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  const db = new Database(join(root, 'library', 'library.sqlite'));
  try {
    const libraryId = catalog.status().id;
    const collection = catalog.saveCollection({ name: 'Protected' });
    const input = {
      libraryId,
      requestId: randomUUID(),
      collectionId: collection.id,
      expectedRevision: 1,
      changes: { name: 'Candidate' },
    };
    expect(
      validateLibrary('library.saveCollection', 'params', { id: collection.id, name: 'Bypass' }),
    ).toBe(false);
    expect(() => catalog.saveCollection({ ...collection, name: 'Bypass' })).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    for (const changes of [{ name: ' ' }, { name: 'x'.repeat(201) }, {}])
      expect(() => catalog.editCollection({ ...input, changes }, actor)).toThrow(
        expect.objectContaining({ code: 'invalidRequest' }),
      );
    expect(() =>
      catalog.collection({ libraryId: 'different', collectionId: collection.id }),
    ).toThrow(expect.objectContaining({ code: 'instanceMismatch' }));
    const page = catalog.collections({ libraryId, parentId: null });
    expect(
      catalog.editCollection({ ...input, changes: { parentId: collection.id } }, actor),
    ).toMatchObject({ state: 'rejected', error: { code: 'invalidRequest' } });
    expect(
      catalog.editCollection(
        { ...input, requestId: randomUUID(), changes: { parentId: 'missing' } },
        actor,
      ),
    ).toMatchObject({ state: 'rejected', error: { code: 'notFound' } });
    catalog.grant({ read: true, write: false, send: false, autoBackup: false });
    expect(() => catalog.editCollection({ ...input, requestId: randomUUID() }, actor)).toThrow(
      expect.objectContaining({ code: 'permissionDenied' }),
    );
    catalog.grant({ read: false, write: false, send: false, autoBackup: false });
    expect(() => catalog.collectionEditResult({ libraryId, requestId: input.requestId })).toThrow(
      expect.objectContaining({ code: 'permissionDenied' }),
    );
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    expect(() =>
      catalog.collections({
        libraryId,
        parentId: null,
        observedLibraryRevision: page.libraryRevision,
      }),
    ).toThrow(expect.objectContaining({ code: 'contentChanged' }));

    // Synthetic deep/corrupt trees exercise the public move without costly repeated creation.
    db.transaction(() => {
      const insert = db.prepare('INSERT INTO collections(id,value) VALUES(?,?)');
      for (let i = 0; i <= collectionLimits.ancestors; i++)
        insert.run(
          `depth-${i}`,
          JSON.stringify({
            id: `depth-${i}`,
            name: `depth-${i}`,
            revision: 1,
            ...(i ? { parentId: `depth-${i - 1}` } : {}),
          }),
        );
      insert.run(
        'cycle-a',
        JSON.stringify({ id: 'cycle-a', name: 'cycle-a', revision: 1, parentId: 'cycle-b' }),
      );
      insert.run(
        'cycle-b',
        JSON.stringify({ id: 'cycle-b', name: 'cycle-b', revision: 1, parentId: 'cycle-a' }),
      );
    })();
    for (const [parentId, code] of [
      [`depth-${collectionLimits.ancestors}`, 'resourceLimit'],
      ['cycle-a', 'invalidRequest'],
    ] as const)
      expect(
        catalog.editCollection(
          { ...input, requestId: randomUUID(), changes: { name: 'Not applied', parentId } },
          actor,
        ),
      ).toMatchObject({ state: 'rejected', error: { code } });
    expect(catalog.collection({ libraryId, collectionId: collection.id })).toEqual(collection);
    db.exec(
      "CREATE TRIGGER fail_collection BEFORE UPDATE ON collections BEGIN SELECT RAISE(ABORT,'synthetic storage failure'); END",
    );
    const storageRequest = { ...input, requestId: randomUUID() };
    expect(() => catalog.editCollection(storageRequest, actor)).toThrow();
    expect(catalog.collection({ libraryId, collectionId: collection.id })).toEqual(collection);
    expect(
      catalog.collectionEditResult({ libraryId, requestId: storageRequest.requestId }).outcome
        .state,
    ).toBe('notFound');
  } finally {
    db.close();
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('collection changes preserve members, search definitions, material bytes and independent backup results', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-collection-members-'));
  let catalog = new LiteratureCatalog(join(root, 'profile'), () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: true });
  try {
    const libraryId = catalog.status().id;
    const group = catalog.saveCollection({ name: 'Selected' });
    const target = catalog.saveCollection({ name: 'Target' });
    const path = join(root, 'paper.txt'),
      bytes = 'Independent source bytes.';
    await writeFile(path, bytes);
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      purpose: 'body',
      version: 'unspecified',
      origin: 'collection-test',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const entry = catalog.batch({ batchId: batch.id }).entries[0];
    if (!entry?.sourceId || !entry.attachmentId) throw new Error('Missing source material');
    const before = catalog.get(entry.sourceId);
    const member = catalog.update({ ...before, sourceId: before.id, collectionIds: [group.id] });
    const attachment = await catalog.attachment(entry.attachmentId);
    const reading = await catalog.saveReadingRecord({
      recordId: randomUUID(),
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
      kind: 'note',
      quote: '',
      body: 'Historical record',
    });
    const searchId = randomUUID();
    const searchRequestId = randomUUID();
    const definition = {
      version: 1 as const,
      where: { field: 'collectionId' as const, operator: 'has' as const, value: group.id },
    };
    catalog.saveSearch(
      {
        libraryId,
        requestId: searchRequestId,
        searchId,
        expectedRevision: 0,
        name: 'Saved selection',
        definition,
      },
      actor,
    );
    expect(() => catalog.collectionEditResult({ libraryId, requestId: searchRequestId })).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    const search = catalog.savedSearch({ libraryId, searchId });
    const input = {
      libraryId,
      requestId: randomUUID(),
      collectionId: group.id,
      expectedRevision: 1,
      changes: { name: 'New name', parentId: target.id },
    };
    expect(catalog.editCollection(input, actor)).toMatchObject({ state: 'committed', revision: 2 });
    expect(catalog.get(before.id)).toEqual(member);
    expect(catalog.savedSearch({ libraryId, searchId })).toEqual(search);
    expect(catalog.search({ libraryId, definition }).sources.map((s) => s.id)).toEqual([before.id]);
    expect(catalog.readingRecord(reading.id)).toEqual(reading);
    expect(
      Buffer.from(
        (await catalog.readAttachment({ attachmentId: attachment.id })).base64,
        'base64',
      ).toString(),
    ).toBe(bytes);

    await catalog.backup();
    for (const [expectedRevision, changes] of [
      [2, { name: 'New name' }],
      [1, { name: 'Stale' }],
    ] as const) {
      const request = { ...input, requestId: randomUUID(), expectedRevision, changes };
      const receipt = catalog.editCollection(request, actor);
      await catalog.close();
      catalog = new LiteratureCatalog(join(root, 'profile'), () => {});
      await catalog.initialize();
      const count = (await catalog.backups()).length;
      await catalog.autoBackup();
      expect(await catalog.backups()).toHaveLength(count + 1);
      expect(
        catalog.collectionEditResult({ libraryId, requestId: request.requestId }).outcome,
      ).toEqual(receipt);
      const backup = (await catalog.backups())[0];
      if (!backup) throw new Error('Missing backup');
      const restored = join(root, `restored-${expectedRevision}`);
      await catalog.restore(backup.id, restored);
      const copy = new LiteratureCatalog(restored, () => {});
      await copy.initialize();
      try {
        const copyId = copy.status().id;
        expect(copyId).not.toBe(libraryId);
        expect(copy.collection({ libraryId: copyId, collectionId: group.id })).toMatchObject({
          id: group.id,
          name: 'New name',
          parentId: target.id,
          revision: 2,
        });
        expect(() =>
          copy.collectionEditResult({ libraryId: copyId, requestId: request.requestId }),
        ).toThrow(expect.objectContaining({ code: 'instanceMismatch' }));
        expect(copy.status()).toMatchObject({ read: true, write: false, send: false });
      } finally {
        await copy.close();
      }
    }
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});
