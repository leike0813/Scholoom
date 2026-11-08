import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import type { LibrarySource } from '../../packages/protocol/dist/library.js';

const require = createRequire(new URL('../../packages/library/package.json', import.meta.url));
const Database = require('better-sqlite3');
const { drizzle } = require('drizzle-orm/better-sqlite3');
const { migrate } = require('drizzle-orm/better-sqlite3/migrator');
const libraryId = 'synthetic-v3-library';
const grants = { read: true, write: false, send: false, autoBackup: false };
const source: LibrarySource = {
  id: 'synthetic-v3-source',
  metadata: {
    title: '独立的旧库题录',
    type: 'article-journal',
    'citation-key': 'LegacyKey',
    extension: { nested: ['原值', { retained: true }] },
  },
  version: 'published',
  revision: 7,
  tags: ['legacy'],
  collectionIds: [],
  relatedIds: [],
  origins: ['synthetic-v3'],
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-02T00:00:00.000Z',
  metadataOrigin: 'provided',
  attachmentState: 'unavailable',
  analysisState: 'notGenerated',
};

async function createLegacy(root: string, version = 3): Promise<string> {
  const profile = join(root, 'profile');
  const migrationsFolder = join(root, `v${version}-migrations`);
  const original = new URL('../../packages/library/src/migrations/', import.meta.url);
  const journal = JSON.parse(await readFile(new URL('meta/_journal.json', original), 'utf8'));
  const entries = journal.entries.slice(0, version) as { tag: string }[];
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
  await mkdir(join(profile, 'library'), { recursive: true });
  const database = new Database(join(profile, 'library', 'library.sqlite'));
  try {
    migrate(drizzle(database), { migrationsFolder });
    database.transaction(() => {
      const put = database.prepare('INSERT INTO meta(key,value) VALUES(?,?)');
      put.run('identity', libraryId);
      put.run('grants', JSON.stringify(grants));
      put.run('revision', '11');
      database
        .prepare('INSERT INTO sources(id,doi,version,value) VALUES(?,?,?,?)')
        .run(source.id, null, source.version, JSON.stringify(source));
      database.pragma(`user_version = ${version}`);
    })();
  } finally {
    database.close();
  }
  return profile;
}

test('v11 collection migration preserves structure, members and its pre-upgrade copy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-v11-collections-'));
  const profile = await createLegacy(root, 11);
  const originals = [
    { id: 'root-a', name: '同名集合' },
    { id: 'root-b', name: '同名集合' },
    { id: 'child', name: '子集合', parentId: 'root-a' },
  ];
  const path = join(profile, 'library', 'library.sqlite');
  const database = new Database(path);
  const member = { ...source, collectionIds: ['root-a', 'child'] };
  for (const collection of originals)
    database
      .prepare('INSERT INTO collections(id,value) VALUES(?,?)')
      .run(collection.id, JSON.stringify(collection));
  database.prepare('UPDATE sources SET value=? WHERE id=?').run(JSON.stringify(member), member.id);
  const recycled = { ...member, id: 'recycled-source' };
  database
    .prepare('INSERT INTO sources(id,doi,version,active,value) VALUES(?,?,?,?,?)')
    .run(recycled.id, null, recycled.version, 0, JSON.stringify(recycled));
  database.close();
  const catalog = new LiteratureCatalog(profile, () => {});
  try {
    await catalog.initialize();
    expect(catalog.collections({}).collections).toEqual(
      [...originals]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((item) => ({ ...item, revision: 1 })),
    );
    expect(catalog.get(source.id)).toMatchObject(member);
    expect(catalog.status()).toMatchObject({ id: libraryId, ...grants });
    for (const [file, expectedVersion] of [
      [path, 13],
      [join(profile, 'library', 'before-migration-v11.sqlite'), 11],
    ] as const) {
      const db = new Database(file, { readonly: true });
      try {
        expect(db.pragma('user_version', { simple: true })).toBe(expectedVersion);
        expect(db.pragma('quick_check', { simple: true })).toBe('ok');
        const recycledRow = db
          .prepare('SELECT active,value FROM sources WHERE id=?')
          .get(recycled.id);
        expect(recycledRow.active).toBe(0);
        expect(JSON.parse(recycledRow.value)).toEqual(recycled);
        if (expectedVersion === 11)
          expect(
            JSON.parse(db.prepare('SELECT value FROM collections WHERE id=?').get('child').value),
          ).toEqual(originals[2]);
      } finally {
        db.close();
      }
    }
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('failed v11 collection migration retains the original database and pre-upgrade copy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-collection-migration-failed-'));
  const profile = await createLegacy(root, 11);
  const path = join(profile, 'library', 'library.sqlite');
  const db = new Database(path);
  db.prepare('INSERT INTO collections(id,value) VALUES(?,?)').run('broken', '{invalid JSON');
  db.close();
  const catalog = new LiteratureCatalog(profile, () => {});
  try {
    await expect(catalog.initialize()).rejects.toMatchObject({ code: 'unavailable' });
    for (const file of [path, join(profile, 'library', 'before-migration-v11.sqlite')]) {
      const copy = new Database(file, { readonly: true });
      try {
        expect(copy.pragma('user_version', { simple: true })).toBe(11);
        expect(copy.prepare('SELECT value FROM collections WHERE id=?').get('broken').value).toBe(
          '{invalid JSON',
        );
      } finally {
        copy.close();
      }
    }
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('v10 attachment migration preserves active and recycled identities and original bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-v10-attachments-'));
  const profile = await createLegacy(root, 10);
  const records = [true, false].map((active, index) => ({
    id: `v10-attachment-${index}`,
    active,
    value: {
      id: `v10-attachment-${index}`,
      sourceId: source.id,
      materialVersionId: `v10-material-${index}`,
      name: `legacy-${index}.html`,
      purpose: '正文',
      storage: 'managed',
      byteLength: 18,
      createdAt: source.createdAt,
    },
  }));
  const bytes = '<p>Old source</p>\n';
  await mkdir(join(profile, 'library', 'materials'), { recursive: true });
  const database = new Database(join(profile, 'library', 'library.sqlite'));
  for (const record of records) {
    const path = join(profile, 'library', 'materials', record.id);
    await writeFile(path, bytes);
    database
      .prepare(
        'INSERT INTO attachments(id,sourceId,purpose,storage,hash,active,value) VALUES(?,?,?,?,?,?,?)',
      )
      .run(
        record.id,
        source.id,
        '正文',
        'managed',
        `legacy-hash-${record.id}`,
        record.active ? 1 : 0,
        JSON.stringify({
          path,
          hash: `legacy-hash-${record.id}`,
          fingerprint: 'legacy',
          byteLength: 18,
          value: record.value,
        }),
      );
  }
  database.close();
  const catalog = new LiteratureCatalog(profile, () => {});
  try {
    await catalog.initialize();
    expect(catalog.status().id).toBe(libraryId);
    const current = new Database(join(profile, 'library', 'library.sqlite'), { readonly: true });
    try {
      expect(current.pragma('user_version', { simple: true })).toBe(13);
      for (const record of records) {
        const row = current
          .prepare('SELECT active,value FROM attachments WHERE id=?')
          .get(record.id);
        expect(row.active).toBe(record.active ? 1 : 0);
        expect(JSON.parse(row.value).value).toEqual({
          ...record.value,
          originalName: record.value.name,
          metadataRevision: 1,
          collectionIds: [],
          tags: [],
        });
        expect(await readFile(join(profile, 'library', 'materials', record.id), 'utf8')).toBe(
          bytes,
        );
      }
    } finally {
      current.close();
    }
    const copy = new Database(join(profile, 'library', 'before-migration-v10.sqlite'), {
      readonly: true,
    });
    try {
      expect(copy.pragma('user_version', { simple: true })).toBe(10);
      for (const record of records)
        expect(
          JSON.parse(copy.prepare('SELECT value FROM attachments WHERE id=?').get(record.id).value)
            .value,
        ).toEqual(record.value);
    } finally {
      copy.close();
    }
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('a failed attachment migration leaves the v10 database and pre-upgrade copy inspectable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-v10-failed-'));
  const profile = await createLegacy(root, 10);
  const path = join(profile, 'library', 'library.sqlite');
  const before = new Database(path);
  before
    .prepare('INSERT INTO attachments(id,sourceId,purpose,storage,hash,value) VALUES(?,?,?,?,?,?)')
    .run('damaged-attachment', source.id, 'body', 'managed', 'old-digest', '{invalid JSON');
  before.close();
  const catalog = new LiteratureCatalog(profile, () => {});
  try {
    await expect(catalog.initialize()).rejects.toMatchObject({ code: 'unavailable' });
    for (const file of [path, join(profile, 'library', 'before-migration-v10.sqlite')]) {
      const db = new Database(file, { readonly: true });
      try {
        expect(db.pragma('user_version', { simple: true })).toBe(10);
        expect(
          db.prepare('SELECT value FROM attachments WHERE id=?').get('damaged-attachment').value,
        ).toBe('{invalid JSON');
      } finally {
        db.close();
      }
    }
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('v3 library migration preserves CSL without inferring originals or formal keys and retains its backup', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-v3-records-'));
  let catalog: LiteratureCatalog | undefined;
  try {
    const profile = await createLegacy(root);
    for (let opening = 0; opening < 2; opening++) {
      catalog = new LiteratureCatalog(profile, () => {});
      await catalog.initialize();
      expect(catalog.status()).toEqual({ id: libraryId, revision: 11, ...grants });
      expect(catalog.get(source.id)).toEqual(source);
      expect(catalog.record({ libraryId, sourceId: source.id })).toEqual({
        sourceId: source.id,
        revision: source.revision,
        citationKey: null,
        originals: [],
      });
      await catalog.close();
      catalog = undefined;
    }
    const current = new Database(join(profile, 'library', 'library.sqlite'), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(current.pragma('user_version', { simple: true })).toBe(13);
    } finally {
      current.close();
    }
    const backup = new Database(join(profile, 'library', 'before-migration-v3.sqlite'), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(backup.pragma('user_version', { simple: true })).toBe(3);
      expect(backup.pragma('quick_check', { simple: true })).toBe('ok');
      expect(backup.prepare("SELECT value FROM meta WHERE key='identity'").get()?.value).toBe(
        libraryId,
      );
      expect(
        JSON.parse(backup.prepare('SELECT value FROM sources WHERE id=?').get(source.id).value),
      ).toEqual(source);
    } finally {
      backup.close();
    }
  } finally {
    await catalog?.close();
    await rm(root, { recursive: true });
  }
});

test('a real version-six database upgrades with a readable pre-migration copy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-note-migration-'));
  let catalog: LiteratureCatalog | undefined;
  try {
    const profile = await createLegacy(root, 6);
    catalog = new LiteratureCatalog(profile, () => {});
    await catalog.initialize();
    expect(catalog.status()).toEqual({ id: libraryId, revision: 11, ...grants });
    const copy = new Database(join(profile, 'library', 'before-migration-v6.sqlite'), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(copy.pragma('user_version', { simple: true })).toBe(6);
      expect(copy.pragma('quick_check', { simple: true })).toBe('ok');
      expect(copy.prepare('SELECT count(*) AS count FROM __drizzle_migrations').get().count).toBe(
        6,
      );
      expect(
        copy.prepare("SELECT name FROM sqlite_master WHERE name='notes'").get(),
      ).toBeUndefined();
    } finally {
      copy.close();
    }
    catalog.grant({ ...grants, write: true });
    const note = await catalog.createNote(
      { libraryId, noteId: randomUUID(), title: 'After upgrade', content: 'migrated' },
      { kind: 'human', id: 'notes-test' },
    );
    expect(note.content).toBe('migrated');
  } finally {
    await catalog?.close();
    await rm(root, { recursive: true });
  }
});

test('a real v7 library upgrades to v8 without changing authority, records or Markdown note revisions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-v7-records-'));
  let catalog: LiteratureCatalog | undefined;
  try {
    const profile = await createLegacy(root, 7);
    const note = {
      id: randomUUID(),
      sourceId: source.id,
      title: '升级前的笔记',
      revision: 2,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
      createdBy: { kind: 'human', id: 'v7-notes-test' },
      updatedBy: { kind: 'human', id: 'v7-notes-test' },
    };
    const versions = ['# 初稿\n\n保留原文。\n', '# 修订\n\n已确认的正文。\n'].map((content) => ({
      file: `${randomUUID()}.md`,
      noteId: note.id,
      digest: createHash('sha256').update(content).digest('hex'),
      content,
    }));
    const current = versions[1];
    if (!current) throw new Error('Missing current v7 note fixture');
    const noteDirectory = join(profile, 'library', 'notes', note.id);
    await mkdir(noteDirectory, { recursive: true });
    for (const version of versions)
      await writeFile(join(noteDirectory, version.file), version.content, 'utf8');
    const noteRow = {
      id: note.id,
      sourceId: source.id,
      active: 1,
      value: JSON.stringify(note),
      file: current.file,
      creation: 'synthetic-v7-note-creation',
    };
    const sourceHistory = { ...source, revision: 6 };
    const seed = new Database(join(profile, 'library', 'library.sqlite'));
    try {
      expect(seed.pragma('user_version', { simple: true })).toBe(7);
      expect(seed.prepare('SELECT count(*) AS count FROM __drizzle_migrations').get().count).toBe(
        7,
      );
      seed
        .prepare(
          'INSERT INTO notes(id,sourceId,active,value,file,creation) VALUES(@id,@sourceId,@active,@value,@file,@creation)',
        )
        .run(noteRow);
      for (const version of versions)
        seed
          .prepare('INSERT INTO note_versions(file,noteId,digest) VALUES(?,?,?)')
          .run(version.file, version.noteId, version.digest);
      seed
        .prepare('INSERT INTO history(sourceId,value) VALUES(?,?)')
        .run(source.id, JSON.stringify(sourceHistory));
    } finally {
      seed.close();
    }
    for (let opening = 0; opening < 2; opening++) {
      catalog = new LiteratureCatalog(profile, () => {});
      await catalog.initialize();
      expect(catalog.status()).toEqual({ id: libraryId, revision: 11, ...grants });
      expect(catalog.get(source.id)).toEqual(source);
      expect(catalog.history({ sourceId: source.id }).sources).toEqual([sourceHistory]);
      expect(await catalog.note({ libraryId, noteId: note.id })).toEqual({
        note,
        content: current.content,
        basis: `${note.revision}:${current.file}`,
      });
      await catalog.close();
      catalog = undefined;
    }
    for (const [filename, version] of [
      ['library.sqlite', 13],
      ['before-migration-v7.sqlite', 7],
    ] as const) {
      const database = new Database(join(profile, 'library', filename), {
        readonly: true,
        fileMustExist: true,
      });
      try {
        expect(database.pragma('user_version', { simple: true })).toBe(version);
        expect(database.pragma('quick_check', { simple: true })).toBe('ok');
        expect(database.prepare("SELECT value FROM meta WHERE key='identity'").get().value).toBe(
          libraryId,
        );
        expect(
          JSON.parse(database.prepare("SELECT value FROM meta WHERE key='grants'").get().value),
        ).toEqual(grants);
        expect(
          JSON.parse(database.prepare('SELECT value FROM sources WHERE id=?').get(source.id).value),
        ).toEqual(source);
        expect(database.prepare('SELECT * FROM notes WHERE id=?').get(note.id)).toEqual(noteRow);
        for (const { content, ...row } of versions) {
          expect(
            database.prepare('SELECT * FROM note_versions WHERE file=?').get(row.file),
          ).toEqual(row);
          expect(await readFile(join(noteDirectory, row.file), 'utf8')).toBe(content);
        }
        expect(
          database.prepare('SELECT count(*) AS count FROM __drizzle_migrations').get().count,
        ).toBe(version);
      } finally {
        database.close();
      }
    }
  } finally {
    await catalog?.close();
    await rm(root, { recursive: true });
  }
});

test('a future library version is rejected while its version and unfamiliar records remain inspectable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-future-records-'));
  const catalog = new LiteratureCatalog(root, () => {});
  const value = { title: '未来版本原值', extension: { nested: ['保留', 5] } };
  try {
    await mkdir(join(root, 'library'));
    const path = join(root, 'library', 'library.sqlite');
    const database = new Database(path);
    try {
      database.exec('CREATE TABLE future_records(id TEXT PRIMARY KEY, value TEXT NOT NULL)');
      database
        .prepare('INSERT INTO future_records(id,value) VALUES(?,?)')
        .run('future-source', JSON.stringify(value));
      database.pragma('user_version = 14');
    } finally {
      database.close();
    }
    await expect(catalog.initialize()).rejects.toMatchObject({ code: 'unavailable' });
    const preserved = new Database(path, { readonly: true, fileMustExist: true });
    try {
      expect(preserved.pragma('user_version', { simple: true })).toBe(14);
      expect(preserved.pragma('quick_check', { simple: true })).toBe('ok');
      expect(
        JSON.parse(
          preserved.prepare('SELECT value FROM future_records WHERE id=?').get('future-source')
            .value,
        ),
      ).toEqual(value);
      expect(
        preserved
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
          .all(),
      ).toEqual([{ name: 'future_records' }]);
    } finally {
      preserved.close();
    }
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('v4 organization migration preserves authority receipts and forbids cross-kind request reuse', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-library-v4-organization-'));
  let catalog: LiteratureCatalog | undefined;
  const original = {
    identity: { instanceId: 'instance', libraryLocator: 'users/local', objectKey: 'ABCD1234' },
    schemaVersion: 'schema44',
    itemType: 'radioBroadcast',
    fields: { title: 'Original', extra: 'untouched' },
    creators: [],
    relations: {},
  };
  const authorityRequest = {
    libraryId,
    requestId: 'old-authority',
    changes: [
      {
        sourceId: source.id,
        revision: 6,
        key: { value: 'Pinned2026', pinned: true, intent: 'explicit' as const },
      },
    ],
  };
  const authorityReceipt = {
    requestId: 'old-authority',
    state: 'committed' as const,
    results: [{ sourceId: source.id, revision: 7 }],
  };
  try {
    const profile = await createLegacy(root, 4);
    const seed = new Database(join(profile, 'library/library.sqlite'));
    try {
      seed
        .prepare('INSERT INTO source_instances(id,requestId,request,label) VALUES(?,?,?,?)')
        .run(
          'instance',
          'old-registration',
          JSON.stringify({ requestId: 'old-registration', libraryId, label: 'Legacy source' }),
          'Legacy source',
        );
      seed
        .prepare('INSERT INTO original_records(identity,sourceId,value) VALUES(?,?,?)')
        .run(
          JSON.stringify(['instance', 'users/local', 'ABCD1234']),
          source.id,
          JSON.stringify(original),
        );
      seed
        .prepare('INSERT INTO citation_keys(sourceId,normalized,value,pinned) VALUES(?,?,?,?)')
        .run(source.id, 'pinned2026', 'Pinned2026', 1);
      seed
        .prepare('INSERT INTO record_operations(requestId,request,value) VALUES(?,?,?)')
        .run(
          authorityRequest.requestId,
          JSON.stringify(authorityRequest),
          JSON.stringify(authorityReceipt),
        );
      seed
        .prepare('INSERT INTO history(sourceId,value) VALUES(?,?)')
        .run(source.id, JSON.stringify({ ...source, revision: 6 }));
    } finally {
      seed.close();
    }
    catalog = new LiteratureCatalog(profile, () => {});
    await catalog.initialize();
    const active = catalog;
    expect(catalog.get(source.id)).toEqual(source);
    expect(catalog.commitResult({ libraryId, requestId: authorityRequest.requestId })).toEqual(
      authorityReceipt,
    );
    expect(catalog.record({ libraryId, sourceId: source.id })).toMatchObject({
      citationKey: { value: 'Pinned2026', pinned: true },
      originals: [original],
    });
    const history = catalog.history({ sourceId: source.id });
    catalog.grant({ ...grants, write: true });
    expect(catalog.commitRecords(authorityRequest)).toEqual(authorityReceipt);
    expect(() =>
      active.organize({
        libraryId,
        requestId: authorityRequest.requestId,
        changes: [{ sourceId: source.id, revision: source.revision, tags: [] }],
      }),
    ).toThrow(expect.objectContaining({ code: 'invalidRequest' }));
    expect(() =>
      active.organizationResult({ libraryId, requestId: authorityRequest.requestId }),
    ).toThrow(expect.objectContaining({ code: 'invalidRequest' }));
    const request = {
      libraryId,
      requestId: randomUUID(),
      changes: [{ sourceId: source.id, revision: source.revision, tags: ['organized'] }],
    };
    const committed = catalog.organize(request);
    expect(committed.state).toBe('committed');
    expect(catalog.record({ libraryId, sourceId: source.id })).toMatchObject({
      citationKey: { value: 'Pinned2026', pinned: true },
      originals: [original],
    });
    expect(catalog.get(source.id).metadata).toEqual(source.metadata);
    expect(catalog.history({ sourceId: source.id }).sources).toEqual([source, ...history.sources]);
    expect(() =>
      active.commitRecords({ ...authorityRequest, requestId: request.requestId }),
    ).toThrow(expect.objectContaining({ code: 'invalidRequest' }));
    await catalog.close();
    catalog = undefined;
    const current = new Database(join(profile, 'library/library.sqlite'), { readonly: true });
    try {
      expect(current.pragma('user_version', { simple: true })).toBe(13);
      expect(
        current
          .prepare('SELECT kind,request,value FROM record_operations WHERE requestId=?')
          .get(authorityRequest.requestId),
      ).toEqual({
        kind: 'authority',
        request: JSON.stringify(authorityRequest),
        value: JSON.stringify(authorityReceipt),
      });
    } finally {
      current.close();
    }
    const before = new Database(join(profile, 'library/before-migration-v4.sqlite'), {
      readonly: true,
    });
    try {
      expect(before.pragma('user_version', { simple: true })).toBe(4);
      expect(
        before
          .prepare('SELECT request,value FROM record_operations WHERE requestId=?')
          .get(authorityRequest.requestId),
      ).toEqual({
        request: JSON.stringify(authorityRequest),
        value: JSON.stringify(authorityReceipt),
      });
    } finally {
      before.close();
    }
  } finally {
    await catalog?.close();
    await rm(root, { recursive: true });
  }
});
