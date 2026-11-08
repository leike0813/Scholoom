import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog, MaterialFiles } from '../../packages/library/dist/node.js';
import type { TrashTarget } from '../../packages/protocol/dist/library.js';

const actor = { kind: 'human', id: 'isolated-test-user' } as const;
const require = createRequire(new URL('../../packages/library/package.json', import.meta.url));
const Database = require('better-sqlite3');
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-trash-'));
  const profile = join(root, 'profile');
  const catalog = new LiteratureCatalog(profile, () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  return { root, profile, catalog };
}
async function ingest(catalog: LiteratureCatalog) {
  const batch = catalog.ingest({
    batchId: randomUUID(),
    json: JSON.stringify([{ title: 'Recoverable paper', DOI: '10.1234/trash' }]),
    version: 'published',
    origin: 'isolated-trash-test',
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const id = catalog.batch({ batchId: batch.id }).entries[0]?.sourceId;
  if (!id) throw new Error('Missing fixture source');
  return catalog.get(id);
}

test('permanent source cleanup removes incoming relations from active and recoverable peers', async () => {
  const { catalog, root } = await setup();
  try {
    const batch = catalog.ingest({
      batchId: randomUUID(),
      json: JSON.stringify([{ title: 'A' }, { title: 'B' }, { title: 'C' }]),
      version: 'unspecified',
      origin: 'relations',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const [a, b, c] = catalog
      .batch({ batchId: batch.id })
      .entries.map((entry) => entry.sourceId as string);
    if (!a || !b || !c) throw new Error('Missing related paper fixtures');
    catalog.update({ ...catalog.get(b), sourceId: b, relatedIds: [a, c] });
    const stale = catalog.get(a);
    const libraryId = catalog.status().id;
    const change = (id: string, revision: number, action: 'trash' | 'restore' | 'purge') =>
      catalog.changeTrash(
        {
          libraryId,
          requestId: randomUUID(),
          target: { kind: 'source', id },
          expectedRevision: revision,
          action,
        },
        actor,
      );
    const hidden = await change(c, catalog.get(c).revision, 'trash');
    expect(hidden.state).toBe('committed');
    const trashed = await change(b, catalog.get(b).revision, 'trash');
    expect(trashed.state).toBe('committed');
    const backup = await catalog.backup();
    const purged = await change(
      b,
      trashed.state === 'committed' ? trashed.record.revision : 0,
      'purge',
    );
    expect(purged).toMatchObject({ state: 'committed', record: { state: 'purged' } });
    expect(catalog.get(a).relatedIds).toEqual([]);
    expect(catalog.get(a).revision).toBe(stale.revision + 1);
    expect(() => catalog.update({ ...stale, sourceId: a })).toThrow(
      expect.objectContaining({ code: 'contentChanged' }),
    );
    expect(catalog.history({ sourceId: a }).sources[0]?.relatedIds).toEqual([b]);
    const hiddenRevision = catalog.trashHistory({ libraryId, target: { kind: 'source', id: c } })
      .records[0]?.revision as number;
    const recoverable = catalog
      .trash({ libraryId })
      .records.find((record) => record.target.id === c);
    expect(recoverable?.revision).toBe(hiddenRevision + 1);
    expect(await change(c, recoverable?.revision as number, 'restore')).toMatchObject({
      state: 'committed',
    });
    expect(catalog.get(c).relatedIds).toEqual([]);
    const copy = await catalog.restore(backup.id, join(root, 'restored-relations'));
    const restored = new LiteratureCatalog(copy.directory, () => {});
    await restored.initialize();
    try {
      expect(restored.get(a).relatedIds).toEqual([b]);
      expect(restored.status().id).not.toBe(libraryId);
    } finally {
      await restored.close();
    }
  } finally {
    await catalog.close();
  }
});

test('legacy one-way edges clear atomically with source purge and interrupted cleanup can resume', async () => {
  const { catalog, profile } = await setup();
  const db = new Database(join(profile, 'library/library.sqlite'));
  try {
    const batch = catalog.ingest({
      batchId: randomUUID(),
      json: JSON.stringify([{ title: 'Legacy A' }, { title: 'Legacy B' }]),
      version: 'unspecified',
      origin: 'legacy-relations',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const [a, b] = catalog
      .batch({ batchId: batch.id })
      .entries.map((entry) => entry.sourceId as string);
    if (!a || !b) throw new Error('Missing legacy relation fixtures');
    db.prepare("UPDATE sources SET value=json_set(value,'$.relatedIds',json(?)) WHERE id=?").run(
      JSON.stringify([b]),
      a,
    );
    const original = catalog.get(a);
    const libraryId = catalog.status().id;
    const trash = await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: b },
        expectedRevision: catalog.get(b).revision,
        action: 'trash',
      },
      actor,
    );
    expect(trash.state).toBe('committed');
    const request = {
      libraryId,
      requestId: randomUUID(),
      target: { kind: 'source' as const, id: b },
      expectedRevision: trash.state === 'committed' ? trash.record.revision : 0,
      action: 'purge' as const,
    };
    db.exec(
      "CREATE TRIGGER fail_source_cleanup BEFORE DELETE ON sources BEGIN SELECT RAISE(FAIL, 'fixture cleanup failure'); END",
    );
    expect(await catalog.changeTrash(request, actor)).toMatchObject({ state: 'pending' });
    expect(catalog.get(a)).toEqual(original);
    expect(catalog.history({ sourceId: a }).sources).toEqual([]);
    db.exec('DROP TRIGGER fail_source_cleanup');
    expect(await catalog.changeTrash(request, actor)).toMatchObject({ state: 'committed' });
    expect(catalog.get(a).relatedIds).toEqual([]);
    expect(catalog.history({ sourceId: a }).sources[0]?.relatedIds).toEqual([b]);
    // A pre-existing dangling identity can be explicitly removed without creating a replacement.
    db.prepare("UPDATE sources SET value=json_set(value,'$.relatedIds',json(?)) WHERE id=?").run(
      JSON.stringify([b, randomUUID()]),
      a,
    );
    const legacy = catalog.get(a);
    expect(catalog.update({ ...legacy, sourceId: a, relatedIds: [] }).relatedIds).toEqual([]);
  } finally {
    db.close();
    await catalog.close();
  }
});

test('an attachment read finishing after source trash rejects its late bytes', async () => {
  const { catalog, root } = await setup();
  const read = MaterialFiles.prototype.read;
  let release = () => {};
  let entered = () => {};
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  try {
    const source = await ingest(catalog),
      libraryId = catalog.status().id;
    const path = join(root, 'late.txt');
    await writeFile(path, 'These bytes must not escape after trash.');
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      sourceId: source.id,
      storage: 'managed',
      purpose: 'body',
      version: 'published',
      origin: 'late-read',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const attachment = (await catalog.attachments({ sourceId: source.id })).attachments[0];
    if (!attachment) throw new Error('Missing delayed attachment');
    MaterialFiles.prototype.read = async function (...args) {
      const bytes = await read.apply(this, args);
      entered();
      await blocked;
      return bytes;
    };
    const result = catalog.readAttachment({ attachmentId: attachment.id });
    const rejected = expect(result).rejects.toMatchObject({ code: 'objectDeleted' });
    await started;
    await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: source.id },
        expectedRevision: source.revision,
        action: 'trash',
      },
      actor,
    );
    release();
    await rejected;
  } finally {
    release();
    MaterialFiles.prototype.read = read;
    await catalog.close();
  }
});

test('purge erases only the selected business data while retaining replay identity and blocking whole undo', async () => {
  const { catalog, profile } = await setup();
  try {
    const libraryId = catalog.status().id;
    const erased = 'private-abstract-to-purge';
    const input = {
      batchId: randomUUID(),
      origin: 'mixed-fixture',
      version: 'published',
      json: JSON.stringify([
        { title: 'Deleted sample', abstract: erased },
        { title: 'Surviving sample', abstract: 'keep-this-abstract' },
      ]),
    };
    const batch = catalog.ingest(input);
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const entries = catalog.batch({ batchId: batch.id }).entries;
    const aId = entries[0]?.sourceId,
      bId = entries[1]?.sourceId;
    if (!aId || !bId) throw new Error('Missing mixed batch sources');
    const a = catalog.get(aId),
      b = catalog.get(bId);
    const commit = {
      libraryId,
      requestId: randomUUID(),
      changes: [
        {
          sourceId: a.id,
          revision: a.revision,
          metadata: { ...a.metadata, abstract: erased },
          key: { value: 'ReusableKey', pinned: true, intent: 'explicit' as const },
        },
        {
          sourceId: b.id,
          revision: b.revision,
          metadata: { ...b.metadata, abstract: 'keep-this-abstract' },
        },
      ],
    };
    const committed = catalog.commitRecords(commit);
    expect(committed.state).toBe('committed');
    const organization = {
      libraryId,
      requestId: randomUUID(),
      changes: [
        { sourceId: a.id, revision: catalog.get(a.id).revision, tags: ['private-tag-to-purge'] },
        { sourceId: b.id, revision: catalog.get(b.id).revision, tags: ['surviving-tag'] },
      ],
    };
    const organized = catalog.organize(organization);
    expect(organized.state).toBe('committed');
    const target = { kind: 'source' as const, id: a.id };
    const revision = catalog.get(a.id).revision;
    await catalog.changeTrash(
      { libraryId, requestId: randomUUID(), target, expectedRevision: revision, action: 'trash' },
      actor,
    );
    expect(
      await catalog.changeTrash(
        {
          libraryId,
          requestId: randomUUID(),
          target,
          expectedRevision: revision + 1,
          action: 'purge',
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed', record: { state: 'purged' } });
    expect(catalog.ingest(input).id).toBe(batch.id);
    expect(() => catalog.ingest({ ...input, origin: 'different-request' })).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    expect(catalog.commitRecords(commit)).toEqual(committed);
    expect(catalog.organize(organization)).toEqual(organized);
    const query = { libraryId, editRequestId: organization.requestId };
    expect(catalog.organizationEdit(query).eligibility.eligible).toBe(false);
    expect(
      catalog.revertOrganization({
        ...query,
        requestId: randomUUID(),
        expectedEditRevision: 1,
        direction: 'undo',
      }),
    ).toMatchObject({ state: 'rejected' });
    expect(catalog.get(b.id).tags).toEqual(['surviving-tag']);
    expect(
      catalog.commitRecords({
        libraryId,
        requestId: randomUUID(),
        changes: [
          {
            sourceId: b.id,
            revision: catalog.get(b.id).revision,
            key: { value: 'ReusableKey', pinned: true, intent: 'explicit' },
          },
        ],
      }).state,
    ).toBe('committed');
    const db = new Database(join(profile, 'library/library.sqlite'), { readonly: true });
    try {
      for (const table of [
        'sources',
        'history',
        'original_records',
        'record_history',
        'record_operations',
        'organization_edits',
        'batches',
        'entries',
      ]) {
        const stored = JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all());
        expect(stored).not.toContain(erased);
        expect(stored).not.toContain('private-tag-to-purge');
      }
      expect(
        db.prepare('SELECT request FROM batches WHERE id = ?').get(batch.id).request,
      ).toContain('keep-this-abstract');
    } finally {
      db.close();
    }
  } finally {
    await catalog.close();
  }
});

test('trash preserves identity and history, reingest uses a new identity, stale restoration never overwrites it', async () => {
  const { catalog, profile } = await setup();
  let reopened: LiteratureCatalog | undefined;
  try {
    const source = await ingest(catalog),
      libraryId = catalog.status().id;
    const target: TrashTarget = { kind: 'source', id: source.id };
    const request = {
      libraryId,
      requestId: randomUUID(),
      target,
      expectedRevision: source.revision,
      action: 'trash' as const,
    };
    const listing = expect(catalog.attachments({ sourceId: source.id })).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    const deleted = await catalog.changeTrash(request, actor);
    await listing;
    expect(deleted).toMatchObject({ state: 'committed', record: { state: 'trashed', actor } });
    expect(await catalog.changeTrash(request, actor)).toEqual(deleted);
    expect(() => catalog.get(source.id)).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
    expect(catalog.list({}).sources).toHaveLength(0);
    const next = await ingest(catalog);
    expect(next.id).not.toBe(source.id);
    expect(
      await catalog.changeTrash(
        {
          ...request,
          requestId: randomUUID(),
          action: 'restore',
          expectedRevision: source.revision + 1,
        },
        actor,
      ),
    ).toMatchObject({ state: 'rejected', error: { code: 'targetAmbiguous' } });
    expect(catalog.get(next.id).metadata.title).toBe(source.metadata.title);
    await catalog.close();
    reopened = new LiteratureCatalog(profile, () => {});
    await reopened.initialize();
    expect(reopened.trashResult({ libraryId, requestId: request.requestId }).outcome).toEqual(
      deleted,
    );
    expect(reopened.trashHistory({ libraryId, target }).records[0]).toMatchObject({
      actor,
      state: 'trashed',
    });
    expect(() => reopened?.get(source.id)).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
  } finally {
    await (reopened ?? catalog).close();
  }
});

test('restoring source retains independently trashed attachments and permanently deleting a link leaves its original file', async () => {
  const { catalog, root } = await setup();
  try {
    const source = await ingest(catalog),
      libraryId = catalog.status().id;
    const path = join(root, 'original.txt');
    await writeFile(path, 'Original data stays here.');
    const fileInput = {
      batchId: randomUUID(),
      paths: [path],
      storage: 'linked' as const,
      purpose: 'body',
      version: 'published',
      origin: 'isolated-trash-test',
      sourceId: source.id,
    };
    const batch = await catalog.importFiles(fileInput);
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const attachment = (await catalog.attachments({ sourceId: source.id })).attachments[0];
    if (!attachment) throw new Error('Missing fixture attachment');
    const target: TrashTarget = { kind: 'attachment', id: attachment.id };
    const request = {
      libraryId,
      requestId: randomUUID(),
      target,
      expectedRevision: 0,
      action: 'trash' as const,
    };
    expect(await catalog.changeTrash(request, actor)).toMatchObject({ state: 'committed' });
    await expect(catalog.readAttachment({ attachmentId: attachment.id })).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    const parent = catalog.get(source.id);
    expect(
      await catalog.changeTrash(
        {
          ...request,
          requestId: randomUUID(),
          target: { kind: 'source', id: source.id },
          expectedRevision: parent.revision,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect(catalog.importFiles(fileInput).id).toBe(batch.id);
    expect(
      await catalog.changeTrash(
        {
          ...request,
          requestId: randomUUID(),
          target: { kind: 'source', id: source.id },
          expectedRevision: parent.revision + 1,
          action: 'restore',
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect((await catalog.attachments({ sourceId: source.id })).attachments).toHaveLength(0);
    expect(
      await catalog.changeTrash(
        { ...request, requestId: randomUUID(), expectedRevision: 1, action: 'restore' },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect((await catalog.attachment(attachment.id)).materialVersionId).toBe(
      attachment.materialVersionId,
    );
    expect(
      await catalog.changeTrash(
        { ...request, requestId: randomUUID(), expectedRevision: 2 },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    const purge = {
      ...request,
      requestId: randomUUID(),
      expectedRevision: 3,
      action: 'purge' as const,
    };
    expect(await catalog.changeTrash(purge, actor)).toMatchObject({
      state: 'committed',
      record: { state: 'purged' },
    });
    expect(await readFile(path, 'utf8')).toBe('Original data stays here.');
    await expect(catalog.attachment(attachment.id)).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    expect(catalog.trashHistory({ libraryId, target }).records.length).toBeGreaterThanOrEqual(4);
  } finally {
    await catalog.close();
  }
});

test('backup retains recoverable bytes and deletion history in an independent library', async () => {
  const { catalog, root } = await setup();
  let copy: LiteratureCatalog | undefined;
  try {
    const source = await ingest(catalog),
      libraryId = catalog.status().id;
    const materialPath = join(root, 'managed.txt');
    await writeFile(materialPath, 'Recoverable managed content.');
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [materialPath],
      sourceId: source.id,
      purpose: 'body',
      storage: 'managed',
      version: 'published',
      origin: 'backup-test',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const attachment = (await catalog.attachments({ sourceId: source.id })).attachments[0];
    if (!attachment) throw new Error('Missing managed attachment');
    const request = {
      libraryId,
      requestId: randomUUID(),
      target: { kind: 'source' as const, id: source.id },
      expectedRevision: source.revision,
      action: 'trash' as const,
    };
    expect(await catalog.changeTrash(request, actor)).toMatchObject({ state: 'committed' });
    const backup = await catalog.backup();
    const destination = join(root, 'restored-profile');
    await catalog.restore(backup.id, destination);
    copy = new LiteratureCatalog(destination, () => {});
    await copy.initialize();
    const copiedId = copy.status().id;
    expect(copiedId).not.toBe(libraryId);
    expect(
      copy.trashHistory({ libraryId: copiedId, target: request.target }).records[0],
    ).toMatchObject({ actor, state: 'trashed' });
    expect(() => copy?.get(source.id)).toThrow(expect.objectContaining({ code: 'objectDeleted' }));
    copy.grant({ read: true, write: true, send: false, autoBackup: false });
    await expect(
      copy.changeTrash({ ...request, libraryId: copiedId }, actor),
    ).rejects.toMatchObject({ code: 'instanceMismatch' });
    expect(
      await copy.changeTrash(
        {
          ...request,
          libraryId: copiedId,
          requestId: randomUUID(),
          expectedRevision: source.revision + 1,
          action: 'restore',
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed' });
    expect(copy.get(source.id).metadata.title).toBe(source.metadata.title);
    expect(
      Buffer.from(
        (await copy.readAttachment({ attachmentId: attachment.id })).base64,
        'base64',
      ).toString(),
    ).toBe('Recoverable managed content.');
    expect(() => catalog.get(source.id)).toThrow(
      expect.objectContaining({ code: 'objectDeleted' }),
    );
  } finally {
    await copy?.close();
    await catalog.close();
  }
});

test('interrupted managed purge stays inspectable and can continue in an independently restored backup', async () => {
  const { catalog, root } = await setup();
  let copy: LiteratureCatalog | undefined;
  const discard = MaterialFiles.prototype.discard;
  let failOnce = true;
  MaterialFiles.prototype.discard = async function (id) {
    if (failOnce) {
      failOnce = false;
      throw new Error('Injected owned file cleanup failure');
    }
    return discard.call(this, id);
  };
  try {
    const source = await ingest(catalog),
      libraryId = catalog.status().id;
    const path = join(root, 'owned.txt');
    await writeFile(path, 'Owned content.');
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      sourceId: source.id,
      storage: 'managed',
      purpose: 'body',
      version: 'published',
      origin: 'purge-interruption',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const request = {
      libraryId,
      requestId: randomUUID(),
      target: { kind: 'source' as const, id: source.id },
      expectedRevision: catalog.get(source.id).revision,
      action: 'trash' as const,
    };
    await catalog.changeTrash(request, actor);
    const purge = {
      ...request,
      requestId: randomUUID(),
      expectedRevision: request.expectedRevision + 1,
      action: 'purge' as const,
    };
    const pending = await catalog.changeTrash(purge, actor);
    expect(pending).toMatchObject({ state: 'pending', record: { state: 'purging' } });
    expect(catalog.trashResult({ libraryId, requestId: purge.requestId }).request).toEqual(purge);
    const backup = await catalog.backup();
    const destination = join(root, 'copy');
    await catalog.restore(backup.id, destination);
    copy = new LiteratureCatalog(destination, () => {});
    await copy.initialize();
    copy.grant({ read: true, write: true, send: false, autoBackup: false });
    const record = copy
      .trash({ libraryId: copy.status().id })
      .records.find((r) => r.target.kind === 'source');
    if (!record) throw new Error('Missing pending purge in backup');
    expect(
      await copy.changeTrash(
        {
          ...purge,
          libraryId: copy.status().id,
          requestId: randomUUID(),
          expectedRevision: record.revision,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed', record: { state: 'purged' } });
    expect(await catalog.changeTrash(purge, actor)).toMatchObject({
      state: 'committed',
      record: { state: 'purged' },
    });
    await expect(
      catalog.changeTrash({ ...purge, requestId: purge.requestId, action: 'restore' }, actor),
    ).rejects.toMatchObject({ code: 'invalidRequest' });
  } finally {
    MaterialFiles.prototype.discard = discard;
    await copy?.close();
    await catalog.close();
  }
});
