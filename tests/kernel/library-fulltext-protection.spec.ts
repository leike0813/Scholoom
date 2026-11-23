import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import { MaterialReading } from '../../packages/material-reading/dist/material-reading.js';
import { OperationError } from '../../packages/protocol/dist/core.js';
import type { LibrarySource } from '../../packages/protocol/dist/library.js';

const require = createRequire(new URL('../../packages/library/package.json', import.meta.url));
const Database = require('better-sqlite3');
const { drizzle } = require('drizzle-orm/better-sqlite3');
const { migrate } = require('drizzle-orm/better-sqlite3/migrator');

const actor = { kind: 'human', id: 'fulltext-protection-host' } as const;
const noteMarker = 'FULLTEXT_PROTECTION_NOTE_MARKER_318';
const attachmentMarker = 'FULLTEXT_PROTECTION_ATTACHMENT_MARKER_642';

type Library = { root: string; profile: string; catalog: LiteratureCatalog; libraryId: string };

async function openLibrary(label: string): Promise<Library> {
  const root = await mkdtemp(join(tmpdir(), `scholoom-fulltext-protection-${label}-`));
  const profile = join(root, 'profile');
  const catalog = new LiteratureCatalog(profile, () => {}, undefined, new MaterialReading());
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  return { root, profile, catalog, libraryId: catalog.status().id };
}

async function ingestSource(catalog: LiteratureCatalog, title: string): Promise<LibrarySource> {
  const batch = catalog.ingest({
    batchId: randomUUID(),
    json: JSON.stringify([{ title }]),
    version: 'published',
    origin: 'fulltext-protection',
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const sourceId = catalog.batch({ batchId: batch.id }).entries[0]?.sourceId;
  if (!sourceId) throw new Error('missing fixture source');
  return catalog.get(sourceId);
}

async function importLinked(
  catalog: LiteratureCatalog,
  root: string,
  sourceId: string,
  name: string,
  body: string,
) {
  const path = join(root, name);
  await writeFile(path, body);
  const batch = catalog.importFiles({
    batchId: randomUUID(),
    paths: [path],
    sourceId,
    storage: 'linked',
    purpose: 'body',
    version: 'published',
    origin: 'fulltext-protection',
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const attachmentId = catalog.batch({ batchId: batch.id }).entries[0]?.attachmentId;
  if (!attachmentId) throw new Error('missing fixture attachment');
  const attachment = await catalog.attachment(attachmentId);
  return { path, attachment };
}

const recordRevision = (receipt: unknown) => {
  const value = receipt as { record?: { revision: number } };
  if (!value.record) throw new Error('missing trash record');
  return value.record.revision;
};

const jobOf = (catalog: LiteratureCatalog, request: { libraryId: string; requestId: string }) =>
  catalog.fulltextJob({ libraryId: request.libraryId, requestId: request.requestId });

test('a restored parent keeps its independently trashed child out and a purge drops derived text', async () => {
  test.setTimeout(120_000);
  const { root, profile, catalog, libraryId } = await openLibrary('trash');
  try {
    const source = await ingestSource(catalog, 'Protected parent source');
    const note = await catalog.createNote(
      {
        libraryId,
        noteId: randomUUID(),
        sourceId: source.id,
        title: 'Protected note',
        content: `note body ${noteMarker}`,
      },
      actor,
    );
    const linked = await importLinked(
      catalog,
      root,
      source.id,
      'protected.html',
      `<p>attachment body ${attachmentMarker}</p>`,
    );
    const request = {
      libraryId,
      requestId: randomUUID(),
      mode: 'refresh' as const,
      kinds: ['note', 'attachment'] as ('note' | 'attachment')[],
      sourceIds: [source.id],
    };
    catalog.prepareFulltext(request, actor);
    await expect
      .poll(() => jobOf(catalog, request).job.state, { timeout: 45_000 })
      .toBe('completed');
    const search = (text: string) =>
      catalog.searchFulltext({
        libraryId,
        definition: { version: 1, text, kinds: ['note', 'attachment'] },
      });
    expect((await search(noteMarker)).groups).toHaveLength(1);
    expect((await search(attachmentMarker)).groups).toHaveLength(1);

    const noteTrash = await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'note', id: note.note.id },
        expectedRevision: note.note.revision,
        action: 'trash',
      },
      actor,
    );
    expect((await search(noteMarker)).groups).toEqual([]);

    const sourceTrash = await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: source.id },
        expectedRevision: source.revision,
        action: 'trash',
      },
      actor,
    );
    expect((await search(noteMarker)).groups).toEqual([]);
    expect((await search(attachmentMarker)).groups).toEqual([]);
    await expect(
      catalog.searchFulltext({
        libraryId,
        definition: { version: 1, text: noteMarker, kinds: ['note'], sourceIds: [source.id] },
      }),
    ).rejects.toMatchObject({ code: 'objectDeleted' });

    await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: source.id },
        expectedRevision: recordRevision(sourceTrash),
        action: 'restore',
      },
      actor,
    );
    expect((await search(noteMarker)).groups).toEqual([]);
    expect((await search(attachmentMarker)).groups).toHaveLength(1);

    await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'note', id: note.note.id },
        expectedRevision: recordRevision(noteTrash),
        action: 'restore',
      },
      actor,
    );
    const restoredNote = catalog
      .fulltextStatus({ libraryId, kinds: ['note'], sourceIds: [source.id] })
      .documents.find((document) => document.objectId === note.note.id);
    expect(restoredNote?.state).toBe('stale');
    const refresh = { ...request, requestId: randomUUID() };
    catalog.prepareFulltext(refresh, actor);
    await expect
      .poll(() => jobOf(catalog, refresh).job.state, { timeout: 45_000 })
      .toBe('completed');
    expect((await search(noteMarker)).groups).toHaveLength(1);

    const attachmentTrash = await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'attachment', id: linked.attachment.id },
        expectedRevision: 0,
        action: 'trash',
      },
      actor,
    );
    expect((await search(attachmentMarker)).groups).toEqual([]);
    await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'attachment', id: linked.attachment.id },
        expectedRevision: recordRevision(attachmentTrash),
        action: 'restore',
      },
      actor,
    );
    expect((await search(attachmentMarker)).groups).toHaveLength(1);

    const secondTrash = await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'attachment', id: linked.attachment.id },
        expectedRevision: recordRevision(attachmentTrash) + 1,
        action: 'trash',
      },
      actor,
    );
    await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'attachment', id: linked.attachment.id },
        expectedRevision: recordRevision(secondTrash),
        action: 'purge',
      },
      actor,
    );
    expect((await search(attachmentMarker)).groups).toEqual([]);
    expect(await readFile(linked.path, 'utf8')).toContain(attachmentMarker);

    const finalTrash = await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: source.id },
        expectedRevision: catalog.get(source.id).revision,
        action: 'trash',
      },
      actor,
    );
    await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: source.id },
        expectedRevision: recordRevision(finalTrash),
        action: 'purge',
      },
      actor,
    );
    const database = new Database(join(profile, 'library', 'library.sqlite'), { readonly: true });
    try {
      for (const table of ['fulltext_fragments', 'fulltext_documents', 'fulltext_results'])
        expect(
          (database.prepare(`SELECT count(*) total FROM ${table}`).get() as { total: number })
            .total,
        ).toBe(0);
      const fts = database
        .prepare(
          "SELECT count(*) total FROM sqlite_master WHERE type='table' AND name='fulltext_fts'",
        )
        .get() as { total: number };
      if (fts.total)
        expect(
          (database.prepare('SELECT count(*) total FROM fulltext_fts').get() as { total: number })
            .total,
        ).toBe(0);
    } finally {
      database.close();
    }
    expect(
      catalog.fulltextStatus({ libraryId, kinds: ['note', 'attachment'] }).coverage.counts,
    ).toMatchObject({ ready: 0, failed: 0, pending: 0, stale: 0 });
  } finally {
    await catalog.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('a note changed outside the library no longer delivers the cached excerpt', async () => {
  const { root, profile, catalog, libraryId } = await openLibrary('external-note');
  try {
    const noteId = randomUUID();
    await catalog.createNote(
      { libraryId, noteId, title: 'Externally changed note', content: `cached ${noteMarker}` },
      actor,
    );
    const request = {
      libraryId,
      requestId: randomUUID(),
      mode: 'refresh' as const,
      kinds: ['note'] as 'note'[],
    };
    catalog.prepareFulltext(request, actor);
    await expect
      .poll(() => jobOf(catalog, request).job.state, { timeout: 45_000 })
      .toBe('completed');
    const definition = { version: 1 as const, text: noteMarker, kinds: ['note'] as 'note'[] };
    expect((await catalog.searchFulltext({ libraryId, definition })).groups).toHaveLength(1);

    const database = new Database(join(profile, 'library', 'library.sqlite'), { readonly: true });
    let file: string;
    try {
      file = (database.prepare('SELECT file FROM notes WHERE id=?').get(noteId) as { file: string })
        .file;
    } finally {
      database.close();
    }
    await writeFile(
      join(profile, 'library', 'notes', noteId, file),
      'replaced outside the library',
    );

    const changed = await catalog.searchFulltext({ libraryId, definition });
    expect(changed.groups).toEqual([]);
    expect(changed.obstacles.map((obstacle) => obstacle.error.code)).toContain('contentChanged');
    expect(JSON.stringify(changed)).not.toContain(noteMarker);
  } finally {
    await catalog.close();
    await rm(root, { recursive: true, force: true });
  }
});

/** Holds one material read so a task can be cancelled, revoked or restarted while it is in flight. */
function gateDocument(catalog: LiteratureCatalog, attachmentId: string) {
  const original = catalog.document.bind(catalog) as unknown as (
    method: string,
    input: { attachmentId: string },
    signal?: AbortSignal,
    waitForCapacity?: boolean,
  ) => Promise<unknown>;
  let entered = false;
  let release = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  const stopped = (signal?: AbortSignal) =>
    new Promise<never>((_resolve, reject) => {
      const fail = () => reject(new OperationError('shuttingDown', '材料读取已停止。'));
      if (signal?.aborted) fail();
      else signal?.addEventListener('abort', fail, { once: true });
    });
  catalog.document = (async (
    method: string,
    input: { attachmentId: string },
    signal?: AbortSignal,
    waitForCapacity?: boolean,
  ) => {
    if (input.attachmentId === attachmentId) {
      entered = true;
      await Promise.race([opened, stopped(signal)]);
    }
    return original(method, input, signal, waitForCapacity);
  }) as unknown as typeof catalog.document;
  return { entered: () => entered, release };
}

test('cancelling a running preparation keeps the confirmed item and stops the pending one', async () => {
  test.setTimeout(120_000);
  const { root, catalog, libraryId } = await openLibrary('cancel');
  try {
    const source = await ingestSource(catalog, 'Cancelled preparation source');
    const first = await importLinked(
      catalog,
      root,
      source.id,
      'first.html',
      `<p>first ${noteMarker}</p>`,
    );
    const second = await importLinked(
      catalog,
      root,
      source.id,
      'second.html',
      `<p>second ${attachmentMarker}</p>`,
    );
    const ordered = [first.attachment, second.attachment].sort((a, b) => a.id.localeCompare(b.id));
    const confirmed = ordered[0];
    const pending = ordered[1];
    if (!confirmed || !pending) throw new Error('missing fixture attachments');
    const confirmedMarker = confirmed.id === first.attachment.id ? noteMarker : attachmentMarker;
    const pendingMarker = confirmedMarker === noteMarker ? attachmentMarker : noteMarker;
    const gate = gateDocument(catalog, pending.id);
    const request = {
      libraryId,
      requestId: randomUUID(),
      mode: 'refresh' as const,
      kinds: ['attachment'] as 'attachment'[],
      sourceIds: [source.id],
    };
    catalog.prepareFulltext(request, actor);
    await expect.poll(() => gate.entered(), { timeout: 45_000 }).toBe(true);
    const running = jobOf(catalog, request);
    expect(running.job.processed).toBeGreaterThan(0);
    expect(running.documents.length).toBeGreaterThan(0);

    expect(catalog.cancelFulltext({ libraryId, requestId: request.requestId }).state).toBe(
      'stopping',
    );
    await expect
      .poll(() => jobOf(catalog, request).job.state, { timeout: 45_000 })
      .toBe('cancelled');
    const cancelled = jobOf(catalog, request);
    expect(cancelled.job.processed).toBeGreaterThan(0);
    expect(cancelled.documents.length).toBeGreaterThan(0);
    expect(
      (
        await catalog.searchFulltext({
          libraryId,
          definition: { version: 1, text: confirmedMarker, kinds: ['attachment'] },
        })
      ).groups,
    ).toHaveLength(1);
    expect(
      (
        await catalog.searchFulltext({
          libraryId,
          definition: { version: 1, text: pendingMarker, kinds: ['attachment'] },
        })
      ).groups,
    ).toEqual([]);
  } finally {
    await catalog.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('a revoked write and a restart both leave the preparation interrupted without replay', async () => {
  test.setTimeout(120_000);
  const revoked = await openLibrary('revoked');
  try {
    const source = await ingestSource(revoked.catalog, 'Revoked preparation source');
    const linked = await importLinked(
      revoked.catalog,
      revoked.root,
      source.id,
      'revoked.html',
      `<p>revoked ${noteMarker}</p>`,
    );
    const gate = gateDocument(revoked.catalog, linked.attachment.id);
    const request = {
      libraryId: revoked.libraryId,
      requestId: randomUUID(),
      mode: 'refresh' as const,
      kinds: ['attachment'] as 'attachment'[],
      sourceIds: [source.id],
    };
    revoked.catalog.prepareFulltext(request, actor);
    await expect.poll(() => gate.entered(), { timeout: 45_000 }).toBe(true);
    revoked.catalog.grant({ read: true, write: false, send: false, autoBackup: false });
    gate.release();
    await expect
      .poll(() => jobOf(revoked.catalog, request).job.state, { timeout: 45_000 })
      .toBe('interrupted');
    expect(jobOf(revoked.catalog, request).job.error?.code).toBe('permissionDenied');
    revoked.catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const afterGrant = jobOf(revoked.catalog, request);
    expect(afterGrant.job.state).toBe('interrupted');
    expect(afterGrant.job.processed).toBe(0);
  } finally {
    await revoked.catalog.close();
    await rm(revoked.root, { recursive: true, force: true });
  }

  const restarted = await openLibrary('restart');
  try {
    const source = await ingestSource(restarted.catalog, 'Restarted preparation source');
    const linked = await importLinked(
      restarted.catalog,
      restarted.root,
      source.id,
      'restarted.html',
      `<p>restarted ${noteMarker}</p>`,
    );
    const gate = gateDocument(restarted.catalog, linked.attachment.id);
    const request = {
      libraryId: restarted.libraryId,
      requestId: randomUUID(),
      mode: 'refresh' as const,
      kinds: ['attachment'] as 'attachment'[],
      sourceIds: [source.id],
    };
    restarted.catalog.prepareFulltext(request, actor);
    await expect.poll(() => gate.entered(), { timeout: 45_000 }).toBe(true);
    await restarted.catalog.close();
    gate.release();

    const reopened = new LiteratureCatalog(restarted.profile, () => {});
    await reopened.initialize();
    const job = jobOf(reopened, request);
    expect(job.job.state).toBe('interrupted');
    expect(job.job.processed).toBe(0);
    expect(job.documents).toEqual([]);
    expect(
      reopened.fulltextStatus({ libraryId: restarted.libraryId, kinds: ['attachment'] }).coverage
        .counts.pending,
    ).toBe(1);
    expect(
      (
        await reopened.searchFulltext({
          libraryId: restarted.libraryId,
          definition: { version: 1, text: noteMarker, kinds: ['attachment'] },
        })
      ).groups,
    ).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(jobOf(reopened, request).job).toEqual(job.job);
    await reopened.close();
  } finally {
    await rm(restarted.root, { recursive: true, force: true });
  }
});

async function createV9Library(root: string, profile: string) {
  const migrationsFolder = join(root, 'v9-migrations');
  const original = new URL('../../packages/library/src/migrations/', import.meta.url);
  const journal = JSON.parse(await readFile(new URL('meta/_journal.json', original), 'utf8'));
  const entries = (journal.entries as { tag: string }[]).slice(0, 9);
  if (entries.length !== 9) throw new Error('unexpected pre-fulltext migration count');
  await mkdir(join(migrationsFolder, 'meta'), { recursive: true });
  for (const entry of entries)
    await copyFile(
      new URL(`${entry.tag}.sql`, original),
      join(migrationsFolder, `${entry.tag}.sql`),
    );
  await writeFile(
    join(migrationsFolder, 'meta', '_journal.json'),
    JSON.stringify({ ...journal, entries }),
  );

  const libraryId = randomUUID();
  const sourceId = randomUUID();
  const noteId = randomUUID();
  const noteFile = `${randomUUID()}.md`;
  const noteText = `# 升级前笔记\n\n${noteMarker}\n`;
  const source: LibrarySource = {
    id: sourceId,
    metadata: { title: '升级前题录', type: 'article-journal' },
    version: 'published',
    revision: 3,
    tags: [],
    collectionIds: [],
    relatedIds: [],
    origins: ['v9-fixture'],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-02T00:00:00.000Z',
    metadataOrigin: 'provided',
    attachmentState: 'unavailable',
    analysisState: 'notGenerated',
  };
  const note = {
    id: noteId,
    sourceId,
    title: '升级前笔记',
    revision: 1,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    createdBy: actor,
    updatedBy: actor,
  };
  await mkdir(join(profile, 'library', 'notes', noteId), { recursive: true });
  await writeFile(join(profile, 'library', 'notes', noteId, noteFile), noteText);
  await mkdir(join(profile, 'library'), { recursive: true });
  const database = new Database(join(profile, 'library', 'library.sqlite'));
  try {
    migrate(drizzle(database), { migrationsFolder });
    database.transaction(() => {
      const put = database.prepare('INSERT INTO meta(key,value) VALUES(?,?)');
      put.run('identity', libraryId);
      put.run(
        'grants',
        JSON.stringify({ read: true, write: true, send: false, autoBackup: false }),
      );
      put.run('revision', '3');
      database
        .prepare('INSERT INTO sources(id,doi,version,value) VALUES(?,?,?,?)')
        .run(sourceId, null, 'published', JSON.stringify(source));
      database
        .prepare('INSERT INTO notes(id,sourceId,value,file,creation) VALUES(?,?,?,?,?)')
        .run(noteId, sourceId, JSON.stringify(note), noteFile, 'v9-fixture');
      database
        .prepare('INSERT INTO note_versions(file,noteId,digest) VALUES(?,?,?)')
        .run(noteFile, noteId, createHash('sha256').update(noteText).digest('hex'));
      database.pragma('user_version = 9');
    })();
  } finally {
    database.close();
  }
  return { libraryId, sourceId, noteId, noteText };
}

test('a v9 library upgrades with its pre-migration copy and a later backup restores an empty derived index', async () => {
  test.setTimeout(120_000);
  const root = await mkdtemp(join(tmpdir(), 'scholoom-fulltext-protection-v9-'));
  const profile = join(root, 'profile');
  const legacy = await createV9Library(root, profile);
  let catalog: LiteratureCatalog | undefined;
  let copy: LiteratureCatalog | undefined;
  try {
    catalog = new LiteratureCatalog(profile, () => {});
    await catalog.initialize();
    const preMigration = join(profile, 'library', 'before-migration-v9.sqlite');
    expect((await stat(preMigration)).isFile()).toBe(true);
    const previous = new Database(preMigration, { readonly: true });
    try {
      expect(previous.pragma('user_version', { simple: true })).toBe(9);
      expect(previous.prepare('SELECT value FROM meta WHERE key=?').get('identity')?.value).toBe(
        legacy.libraryId,
      );
      expect(previous.prepare('SELECT id FROM notes WHERE id=?').get(legacy.noteId)).toBeTruthy();
    } finally {
      previous.close();
    }
    expect(catalog.status()).toMatchObject({
      id: legacy.libraryId,
      revision: 3,
      read: true,
      write: true,
      send: false,
    });
    expect(
      (await catalog.note({ libraryId: legacy.libraryId, noteId: legacy.noteId })).content,
    ).toBe(legacy.noteText);
    expect(
      catalog.fulltextStatus({ libraryId: legacy.libraryId, kinds: ['note'] }).coverage.counts
        .pending,
    ).toBe(1);

    const request = {
      libraryId: legacy.libraryId,
      requestId: randomUUID(),
      mode: 'refresh' as const,
      kinds: ['note'] as 'note'[],
    };
    catalog.prepareFulltext(request, actor);
    await expect
      .poll(() => catalog && jobOf(catalog, request).job.state, { timeout: 45_000 })
      .toBe('completed');
    const definition = { version: 1 as const, text: noteMarker, kinds: ['note'] as 'note'[] };
    expect(
      (await catalog.searchFulltext({ libraryId: legacy.libraryId, definition })).groups,
    ).toHaveLength(1);

    const backup = await catalog.backup();
    const current = await catalog.note({ libraryId: legacy.libraryId, noteId: legacy.noteId });
    const saved = await catalog.saveNote(
      {
        libraryId: legacy.libraryId,
        noteId: legacy.noteId,
        expectedRevision: current.note.revision,
        basis: current.basis,
        content: '备份之后的修订内容',
      },
      actor,
    );
    expect(saved.note.revision).toBeGreaterThan(current.note.revision);

    const destination = join(root, 'restored');
    await mkdir(destination, { recursive: true });
    const restored = await catalog.restore(backup.id, join(destination, 'copy'));
    copy = new LiteratureCatalog(restored.directory, () => {});
    await copy.initialize();
    expect(copy.status().id).not.toBe(legacy.libraryId);
    expect(copy.status()).toMatchObject({ read: true, write: false, send: false });
    expect((await copy.note({ libraryId: copy.status().id, noteId: legacy.noteId })).content).toBe(
      legacy.noteText,
    );
    expect(() =>
      copy?.fulltextJob({ libraryId: copy.status().id, requestId: request.requestId }),
    ).toThrow();
    expect(
      copy.fulltextStatus({ libraryId: copy.status().id, kinds: ['note'] }).coverage.counts.pending,
    ).toBe(1);
    expect((await copy.searchFulltext({ libraryId: copy.status().id, definition })).groups).toEqual(
      [],
    );
    const copyDatabase = new Database(join(restored.directory, 'library', 'library.sqlite'), {
      readonly: true,
    });
    try {
      for (const table of ['fulltext_fragments', 'fulltext_documents', 'fulltext_results'])
        expect(
          (copyDatabase.prepare(`SELECT count(*) total FROM ${table}`).get() as { total: number })
            .total,
        ).toBe(0);
    } finally {
      copyDatabase.close();
    }

    expect(
      (await catalog.note({ libraryId: legacy.libraryId, noteId: legacy.noteId })).content,
    ).toBe('备份之后的修订内容');
    expect(
      catalog.fulltextStatus({ libraryId: legacy.libraryId, kinds: ['note'] }).documents[0]?.state,
    ).toBe('stale');
  } finally {
    await copy?.close();
    await catalog?.close();
    await rm(root, { recursive: true, force: true });
  }
});
