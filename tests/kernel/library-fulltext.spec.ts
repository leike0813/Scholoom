import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import { MaterialReading } from '../../packages/material-reading/dist/material-reading.js';
import { epubFixture, htmlFixture } from '../document-fixture.js';
import { malformedPdf, syntheticPdf, textlessPdf } from '../pdf-fixture.js';

const require = createRequire(new URL('../../packages/library/package.json', import.meta.url));
const Database = require('better-sqlite3');
const actor = { kind: 'human', id: 'fulltext-test' } as const;
async function open() {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-fulltext-'));
  const catalog = new LiteratureCatalog(
    join(root, 'profile'),
    () => {},
    undefined,
    new MaterialReading(),
  );
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  return { root, catalog, libraryId: catalog.status().id };
}
async function prepared(catalog: LiteratureCatalog, sourceIds?: string[]) {
  const input = {
    libraryId: catalog.status().id,
    requestId: randomUUID(),
    mode: 'refresh' as const,
    kinds: ['note', 'attachment'] as ('note' | 'attachment')[],
    ...(sourceIds ? { sourceIds } : {}),
  };
  catalog.prepareFulltext(input, actor);
  await expect
    .poll(
      () =>
        catalog.fulltextJob({ libraryId: input.libraryId, requestId: input.requestId }).job.state,
      { timeout: 45000 },
    )
    .toBe('completed');
  return input;
}
async function imported(
  catalog: LiteratureCatalog,
  root: string,
  name: string,
  bytes: Buffer | string,
  storage: 'managed' | 'linked' = 'managed',
) {
  const path = join(root, name);
  await writeFile(path, bytes);
  const batch = catalog.importFiles({
    batchId: randomUUID(),
    paths: [path],
    storage,
    purpose: '正文',
    version: 'unspecified',
    origin: 'fulltext-test',
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
  const entry = catalog.batch({ batchId: batch.id }).entries[0];
  assert(entry?.sourceId);
  const attachment = (await catalog.attachments({ sourceId: entry.sourceId })).attachments[0];
  assert(attachment);
  return { path, attachment, sourceId: entry.sourceId };
}
test('notes share literal Unicode discovery, stable grouping, revision paging and current basis', async () => {
  const { catalog, libraryId } = await open();
  try {
    const ids: string[] = [];
    for (const content of ['中文检索 Cafe\u0301 100%_ "quoted"', '第二份中文笔记', '无关文本']) {
      const noteId = randomUUID();
      ids.push(noteId);
      await catalog.createNote({ libraryId, noteId, title: '正文来源', content }, actor);
    }
    expect(catalog.fulltextStatus({ libraryId, kinds: ['note'] }).coverage.counts.pending).toBe(3);
    const request = await prepared(catalog);
    expect(catalog.prepareFulltext(request, actor).processed).toBe(3);
    expect(() => catalog.prepareFulltext({ ...request, mode: 'rebuild' }, actor)).toThrow();
    for (const text of ['中文', '中文检索', 'CAFÉ', '%_', '"quoted"']) {
      const result = await catalog.searchFulltext({
        libraryId,
        definition: { version: 1, text, kinds: ['note'] },
      });
      expect(result.groups.length).toBeGreaterThan(0);
      expect(result.groups.flatMap((g) => g.hits).every((h) => h.ref.source === 'note')).toBe(true);
    }
    const first = await catalog.searchFulltext({
      libraryId,
      definition: { version: 1, text: '中文', kinds: ['note'] },
      limit: 1,
    });
    assert(first.nextCursor);
    const next = await catalog.searchFulltext({
      libraryId,
      definition: first.nextCursor.definition,
      cursor: first.nextCursor,
      limit: 1,
    });
    expect(next.groups).toHaveLength(1);
    expect(next.groups[0]?.key).not.toBe(first.groups[0]?.key);
    expect(next.nextCursor).toBeUndefined();
    const noteId = ids[0];
    assert(noteId);
    const original = await catalog.note({ libraryId, noteId });
    await catalog.saveNote(
      {
        libraryId,
        noteId,
        expectedRevision: original.note.revision,
        basis: original.basis,
        content: '全新修订文字',
      },
      actor,
    );
    await expect(
      catalog.searchFulltext({
        libraryId,
        definition: first.nextCursor.definition,
        cursor: first.nextCursor,
      }),
    ).rejects.toMatchObject({ code: 'contentChanged' });
    expect(
      (
        await catalog.searchFulltext({
          libraryId,
          definition: { version: 1, text: 'quoted', kinds: ['note'] },
        })
      ).groups,
    ).toHaveLength(0);
    expect(catalog.fulltextStatus({ libraryId, kinds: ['note'] }).coverage.counts.stale).toBe(1);
    await prepared(catalog);
    expect(
      (
        await catalog.searchFulltext({
          libraryId,
          definition: { version: 1, text: '全新', kinds: ['note'] },
        })
      ).groups,
    ).toHaveLength(1);
    for (const text of [' ', '\0', 'a'.repeat(201)])
      await expect(
        catalog.searchFulltext({ libraryId, definition: { version: 1, text, kinds: ['note'] } }),
      ).rejects.toMatchObject({ code: 'invalidRequest' });
  } finally {
    await catalog.close();
  }
});
test('four real readers distinguish textless, malformed, unsupported and externally changed materials', async () => {
  test.setTimeout(120000);
  const { root, catalog, libraryId } = await open();
  try {
    await catalog.createNote(
      { libraryId, noteId: randomUUID(), title: '真实笔记', content: '文献 evidence 42' },
      actor,
    );
    for (const [name, bytes] of [
      ['paper.pdf', syntheticPdf()],
      ['book.epub', epubFixture(3)],
      ['snapshot.html', htmlFixture],
      ['scan.pdf', textlessPdf()],
      ['broken.pdf', malformedPdf()],
      ['other.bin', 'opaque'],
    ] as const)
      await imported(catalog, root, name, bytes);
    await prepared(catalog);
    const status = catalog.fulltextStatus({ libraryId, kinds: ['note', 'attachment'] });
    expect(status.coverage.counts).toMatchObject({
      ready: 4,
      noText: 1,
      failed: 1,
      unsupported: 1,
    });
    const result = await catalog.searchFulltext({
      libraryId,
      definition: { version: 1, text: 'evidence', kinds: ['note', 'attachment'] },
    });
    expect(result.groups).toHaveLength(4);
    expect(new Set(result.groups.flatMap((g) => g.hits.map((h) => h.position.kind)))).toEqual(
      new Set(['text', 'pdf', 'document']),
    );
    const linked = await imported(
      catalog,
      root,
      'linked.html',
      '<p>EXTERNAL_SECRET 正文</p>',
      'linked',
    );
    await prepared(catalog, [linked.sourceId]);
    expect(
      (
        await catalog.searchFulltext({
          libraryId,
          definition: { version: 1, text: 'EXTERNAL_SECRET', kinds: ['attachment'] },
        })
      ).groups,
    ).toHaveLength(1);
    await writeFile(linked.path, '<p>different new body</p>');
    const changed = await catalog.searchFulltext({
      libraryId,
      definition: { version: 1, text: 'EXTERNAL_SECRET', kinds: ['attachment'] },
    });
    expect(changed.groups).toHaveLength(0);
    expect(changed.obstacles[0]?.error.code).toBe('contentChanged');
  } finally {
    await catalog.close();
  }
});
test('backup excludes derived external text and original tasks, restart retains confirmed index', async () => {
  const { root, catalog, libraryId } = await open();
  let reopened: LiteratureCatalog | undefined;
  try {
    const marker = 'UNIQUE_EXTERNAL_MARKER_82627';
    const linked = await imported(catalog, root, 'linked.html', `<p>${marker}</p>`, 'linked');
    const request = await prepared(catalog);
    const backup = await catalog.backup();
    const bytes = await readFile(join(catalog.directory, 'backups', backup.id, 'library.sqlite'));
    expect(bytes.includes(Buffer.from(marker))).toBe(false);
    const restored = await catalog.restore(backup.id, join(root, 'copy'));
    const copy = new LiteratureCatalog(restored.directory, () => {});
    await copy.initialize();
    try {
      expect(copy.status()).toMatchObject({ write: false, send: false });
      expect(() =>
        copy.fulltextJob({ libraryId: copy.status().id, requestId: request.requestId }),
      ).toThrow();
      expect(
        copy.fulltextStatus({ libraryId: copy.status().id, kinds: ['attachment'] }).coverage.counts
          .pending,
      ).toBe(1);
    } finally {
      await copy.close();
    }
    await catalog.close();
    reopened = new LiteratureCatalog(
      join(root, 'profile'),
      () => {},
      undefined,
      new MaterialReading(),
    );
    await reopened.initialize();
    expect(
      (
        await reopened.searchFulltext({
          libraryId,
          definition: {
            version: 1,
            text: marker,
            kinds: ['attachment'],
            sourceIds: [linked.sourceId],
          },
        })
      ).groups,
    ).toHaveLength(1);
    const db = new Database(join(reopened.directory, 'library.sqlite'), { readonly: true });
    try {
      expect(db.pragma('user_version', { simple: true })).toBe(13);
    } finally {
      db.close();
    }
  } finally {
    await (reopened ?? catalog).close();
  }
});
test('grouping filters stale children before its excerpt limit and preserves normalization across fragments', async () => {
  const { catalog, libraryId } = await open();
  try {
    const batch = catalog.ingest({
      batchId: randomUUID(),
      origin: 'group',
      version: 'published',
      json: JSON.stringify([{ title: '同一文献' }]),
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const sourceId = catalog.list({}).sources[0]?.id;
    assert(sourceId);
    const a = await catalog.createNote(
      {
        libraryId,
        noteId: '00000000-0000-4000-8000-000000000001',
        sourceId,
        title: '旧子笔记',
        content: 'shared fragment '.repeat(200),
      },
      actor,
    );
    const b = await catalog.createNote(
      {
        libraryId,
        noteId: '00000000-0000-4000-8000-000000000002',
        sourceId,
        title: '有效子笔记',
        content: 'shared fragment Café',
      },
      actor,
    );
    const boundary = `${'x'.repeat(500)}跨界词🙂Cafe\u0301${'y'.repeat(800)}`;
    await catalog.createNote(
      { libraryId, noteId: randomUUID(), title: '跨分片', content: boundary },
      actor,
    );
    await prepared(catalog);
    await catalog.saveNote(
      {
        libraryId,
        noteId: a.note.id,
        basis: a.basis,
        expectedRevision: a.note.revision,
        content: '旧词已移除',
      },
      actor,
    );
    const result = await catalog.searchFulltext({
      libraryId,
      definition: { version: 1, text: 'shared fragment', kinds: ['note'], sourceIds: [sourceId] },
    });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]?.hits.every((h) => h.objectId === b.note.id)).toBe(true);
    const fragments = await catalog.searchFulltext({
      libraryId,
      definition: { version: 1, text: '跨界词🙂CAFÉ', kinds: ['note'] },
    });
    expect(fragments.groups).toHaveLength(1);
    expect(fragments.groups[0]?.hits[0]?.quote).toContain('Cafe\u0301');
  } finally {
    await catalog.close();
  }
});

test('a missing derived index preserves authority and can be explicitly rebuilt', async () => {
  const { root, catalog, libraryId } = await open();
  let current = catalog;
  try {
    const noteId = randomUUID();
    await catalog.createNote(
      { libraryId, noteId, title: '权威仍可读取', content: '可重建独立正文' },
      actor,
    );
    await prepared(catalog);
    await catalog.close();
    const db = new Database(join(catalog.directory, 'library.sqlite'));
    try {
      db.exec('DROP TABLE fulltext_fts');
    } finally {
      db.close();
    }
    current = new LiteratureCatalog(join(root, 'profile'), () => {});
    await current.initialize();
    expect((await current.note({ libraryId, noteId })).content).toBe('可重建独立正文');
    expect(current.list({}).sources).toHaveLength(0);
    await expect(
      current.searchFulltext({
        libraryId,
        definition: { version: 1, text: '可重建', kinds: ['note'] },
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    const request = {
      libraryId,
      requestId: randomUUID(),
      mode: 'rebuild' as const,
      kinds: ['note'] as 'note'[],
    };
    current.prepareFulltext(request, actor);
    await expect
      .poll(() => current.fulltextJob({ libraryId, requestId: request.requestId }).job.state)
      .toBe('completed');
    expect(
      (
        await current.searchFulltext({
          libraryId,
          definition: { version: 1, text: '可重建', kinds: ['note'] },
        })
      ).groups,
    ).toHaveLength(1);
  } finally {
    await current.close();
  }
});

test('cancel, read-only queries and revoked preparation preserve original task identity', async () => {
  const { catalog, libraryId } = await open();
  try {
    for (let i = 0; i < 4; i++)
      await catalog.createNote(
        { libraryId, noteId: randomUUID(), title: '准备来源', content: 'cancel sample' },
        actor,
      );
    const request = {
      libraryId,
      requestId: randomUUID(),
      mode: 'refresh' as const,
      kinds: ['note'] as 'note'[],
    };
    const identity = { libraryId, requestId: request.requestId };
    catalog.prepareFulltext(request, actor);
    expect(catalog.cancelFulltext(identity).state).toBe('stopping');
    await expect.poll(() => catalog.fulltextJob(identity).job.state).toBe('cancelled');
    const original = catalog.fulltextJob(identity).job;
    expect(catalog.prepareFulltext(request, actor)).toEqual(original);
    catalog.grant({ read: true, write: false, send: false, autoBackup: false });
    expect(() => catalog.prepareFulltext({ ...request, requestId: randomUUID() }, actor)).toThrow();
    expect(catalog.fulltextJob(identity).job).toEqual(original);
    catalog.grant({ read: false, write: false, send: false, autoBackup: false });
    await expect(
      catalog.searchFulltext({
        libraryId,
        definition: { version: 1, text: 'cancel', kinds: ['note'] },
      }),
    ).rejects.toMatchObject({ code: 'permissionDenied' });
  } finally {
    await catalog.close();
  }
});
