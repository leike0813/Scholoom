import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';

test('unfiled collection conditions filter before paging and retain explicit membership checks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-unfiled-query-'));
  const catalog = new LiteratureCatalog(root, () => {});
  try {
    await catalog.initialize();
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const libraryId = catalog.status().id;
    const collection = catalog.saveCollection({ name: 'Filed papers' });
    const child = catalog.saveCollection({ name: 'Child', parentId: collection.id });
    const titles = Array.from({ length: 32 }, (_, i) => `Unfiled-${String(i).padStart(2, '0')}`);
    const batch = catalog.ingest({
      batchId: randomUUID(),
      origin: 'unfiled-query',
      version: 'unspecified',
      json: JSON.stringify(titles.map((title) => ({ title }))),
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const sources = catalog.list({ limit: 100 }).sources;
    for (const [index, target] of [collection, child].entries()) {
      const source = sources.find((item) => item.metadata.title === titles[index]);
      if (!source) throw new Error('Missing classified sample');
      catalog.update({
        sourceId: source.id,
        revision: source.revision,
        metadata: source.metadata,
        tags: source.tags,
        relatedIds: source.relatedIds,
        collectionIds: [target.id],
      });
    }
    const definition = {
      version: 1 as const,
      where: { field: 'collectionId' as const, operator: 'exists' as const, value: false },
      sort: { field: 'title' as const, direction: 'asc' as const },
    };
    const first = catalog.search({ libraryId, definition, limit: 25 });
    expect(first.sources.map((source) => source.metadata.title)).toEqual(titles.slice(2, 27));
    if (first.nextOffset === undefined) throw new Error('Missing second page');
    const next = catalog.search({
      libraryId,
      definition,
      offset: first.nextOffset,
      observedLibraryRevision: first.libraryRevision,
      limit: 25,
    });
    expect(next.sources.map((source) => source.metadata.title)).toEqual(titles.slice(27));
    expect(next.nextOffset).toBeUndefined();
    expect(
      catalog
        .search({
          libraryId,
          definition: { ...definition, where: { ...definition.where, value: true } },
        })
        .sources.map((source) => source.metadata.title),
    ).toEqual(titles.slice(0, 2));
    expect(() =>
      catalog.search({
        libraryId,
        definition: {
          version: 1,
          where: { field: 'collectionId', operator: 'has', value: randomUUID() },
        },
      }),
    ).toThrow(expect.objectContaining({ code: 'notFound' }));
    const trashed = sources.find((source) => source.metadata.title === titles[31]);
    if (!trashed) throw new Error('Missing trash sample');
    await catalog.changeTrash(
      {
        libraryId,
        requestId: randomUUID(),
        target: { kind: 'source', id: trashed.id },
        expectedRevision: trashed.revision,
        action: 'trash',
      },
      { kind: 'human', id: 'unfiled-query-test' },
    );
    expect(
      catalog.search({ libraryId, definition, limit: 100 }).sources.map((source) => source.id),
    ).not.toContain(trashed.id);
  } finally {
    await catalog.close();
  }
});

test('structured catalog conditions filter authors and years before paging', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-search-'));
  const catalog = new LiteratureCatalog(root, () => {});
  try {
    await catalog.initialize();
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const batch = catalog.ingest({
      batchId: randomUUID(),
      origin: 'search-fixture',
      version: 'published',
      json: JSON.stringify([
        {
          title: 'Early study',
          author: [{ literal: '研究机构甲' }],
          issued: { 'date-parts': [[2021]] },
        },
        {
          title: 'New study',
          author: [{ literal: '研究机构甲' }],
          issued: { 'date-parts': [[2024]] },
        },
        {
          title: 'Other author',
          author: [{ family: 'Zhang', given: 'San' }],
          issued: { 'date-parts': [[2025]] },
        },
      ]),
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const page = catalog.search({
      libraryId: catalog.status().id,
      definition: {
        version: 1,
        where: {
          kind: 'all',
          conditions: [
            { field: 'author', operator: 'contains', value: '机构甲' },
            { field: 'issuedYear', operator: 'gte', value: 2022 },
          ],
        },
      },
      limit: 1,
    });
    expect(page.sources.map((source) => source.metadata.title)).toEqual(['New study']);
    expect(page.scope).toBe('catalog');
    expect(page.nextOffset).toBeUndefined();
    for (const conditions of [
      [
        { field: 'doi', operator: 'exists', value: false },
        { field: 'title', operator: 'equals', value: 'IMPOSSIBLE' },
      ],
      [
        { field: 'title', operator: 'equals', value: 'IMPOSSIBLE' },
        { field: 'doi', operator: 'exists', value: false },
      ],
    ] as const)
      expect(
        catalog.search({
          libraryId: catalog.status().id,
          definition: { version: 1, where: { kind: 'all', conditions: [...conditions] } },
        }).sources,
      ).toEqual([]);
  } finally {
    await catalog.close();
  }
});

test('saved search revisions survive restart and original requests never resurrect a deletion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-search-saved-'));
  let catalog = new LiteratureCatalog(root, () => {});
  const actor = { kind: 'human', id: 'search-test' } as const;
  try {
    await catalog.initialize();
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const libraryId = catalog.status().id;
    const input = {
      libraryId,
      searchId: randomUUID(),
      requestId: randomUUID(),
      expectedRevision: 0,
      name: 'Recent work',
      definition: {
        version: 1 as const,
        where: { field: 'issuedYear' as const, operator: 'gte' as const, value: 2022 },
      },
    };
    expect(catalog.saveSearch(input, actor)).toMatchObject({ state: 'committed', revision: 1 });
    await catalog.close();
    catalog = new LiteratureCatalog(root, () => {});
    await catalog.initialize();
    expect(catalog.savedSearch({ libraryId, searchId: input.searchId })).toMatchObject({
      name: 'Recent work',
      revision: 1,
      definition: input.definition,
    });
    expect(
      catalog.saveSearch(
        { ...input, requestId: randomUUID(), expectedRevision: 1, name: 'Renamed' },
        actor,
      ),
    ).toMatchObject({ state: 'committed', revision: 2 });
    expect(
      catalog.saveSearch({ ...input, requestId: randomUUID(), expectedRevision: 1 }, actor),
    ).toMatchObject({ state: 'rejected', error: { code: 'contentChanged' } });
    expect(
      catalog.deleteSavedSearch(
        { libraryId, searchId: input.searchId, requestId: randomUUID(), expectedRevision: 2 },
        actor,
      ),
    ).toMatchObject({ state: 'committed', revision: 3 });
    expect(catalog.saveSearch(input, actor)).toMatchObject({ state: 'committed', revision: 1 });
    expect(() => catalog.savedSearch({ libraryId, searchId: input.searchId })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(catalog.savedSearches({ libraryId }).searches).toEqual([]);
  } finally {
    await catalog.close();
  }
});

test('structured result bytes include the envelope and the next page continues without overlap', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-search-bytes-'));
  const catalog = new LiteratureCatalog(root, () => {});
  try {
    await catalog.initialize();
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    for (let batchIndex = 0; batchIndex < 4; batchIndex++) {
      const batch = catalog.ingest({
        batchId: randomUUID(),
        origin: 'page-budget-fixture',
        version: 'published',
        json: JSON.stringify(
          Array.from({ length: 10 }, (_, i) => ({
            title: `${batchIndex}-${i}`,
            extension: 'a'.repeat(14000),
          })),
        ),
      });
      await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
      expect(catalog.batch({ batchId: batch.id }).batch.failed).toBe(0);
    }
    const libraryId = catalog.status().id;
    const first = catalog.search({ libraryId, definition: { version: 1 }, limit: 100 });
    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(524288);
    expect(first.sources.length).toBeGreaterThan(0);
    expect(first.nextOffset).toBe(first.sources.length);
    const second = catalog.search({
      libraryId,
      definition: { version: 1 },
      limit: 100,
      offset: first.sources.length,
      observedLibraryRevision: first.libraryRevision,
    });
    expect(new Set([...first.sources, ...second.sources].map((source) => source.id)).size).toBe(40);
    expect(second.nextOffset).toBeUndefined();
  } finally {
    await catalog.close();
  }
});
