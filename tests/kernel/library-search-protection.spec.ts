import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';
import type { CatalogQuery, LibrarySource } from '../../packages/protocol/dist/library.js';

const require = createRequire(new URL('../../packages/library/package.json', import.meta.url));
const Database = require('better-sqlite3');
const { drizzle } = require('drizzle-orm/better-sqlite3');
const { migrate } = require('drizzle-orm/better-sqlite3/migrator');

const actor = { kind: 'human', id: 'search-protection-host' } as const;
type Access = { read: boolean; write: boolean; send: boolean; autoBackup: boolean };
const grants: Access = { read: true, write: true, send: false, autoBackup: false };

type Leaf = { field: string; operator: string; value: string | number | boolean };
type Node = Leaf | { kind: 'all' | 'any'; conditions: Node[] };
type Definition = {
  version: 1;
  where?: Node;
  sort?: { field: string; direction: 'asc' | 'desc' };
};

const leaf = (field: string, operator: string, value: string | number | boolean): Leaf => ({
  field,
  operator,
  value,
});
const group = (kind: 'all' | 'any', conditions: Node[]): Node => ({ kind, conditions });
const definition = (where?: Node, sort?: Definition['sort']): CatalogQuery =>
  ({
    version: 1,
    ...(where ? { where } : {}),
    ...(sort ? { sort } : {}),
  }) as unknown as CatalogQuery;
const titles = (result: { sources: LibrarySource[] }): string[] =>
  result.sources.map((source) => source.metadata.title).sort();
const firstOf = (values: LibrarySource[]): LibrarySource => {
  const [value] = values;
  if (!value) throw new Error('missing catalog sample');
  return value;
};

async function openCatalog(label: string, access: Access = grants) {
  const root = await mkdtemp(join(tmpdir(), `scholoom-search-protection-${label}-`));
  const profile = join(root, 'profile');
  const catalog = new LiteratureCatalog(profile, () => {});
  await catalog.initialize();
  catalog.grant(access);
  return { root, profile, catalog };
}

async function ingest(
  catalog: LiteratureCatalog,
  samples: Record<string, unknown>[],
): Promise<void> {
  const batch = catalog.ingest({
    batchId: randomUUID(),
    origin: 'search-protection-fixture',
    version: 'published',
    json: JSON.stringify(samples),
  });
  await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
}

const search = (
  catalog: LiteratureCatalog,
  where?: Node,
  extra: {
    limit?: number;
    offset?: number;
    observedLibraryRevision?: number;
    sort?: Definition['sort'];
  } = {},
) =>
  catalog.search({
    libraryId: catalog.status().id,
    definition: definition(where, extra.sort),
    ...(extra.limit === undefined ? {} : { limit: extra.limit }),
    ...(extra.offset === undefined ? {} : { offset: extra.offset }),
    ...(extra.observedLibraryRevision === undefined
      ? {}
      : { observedLibraryRevision: extra.observedLibraryRevision }),
  });

test('structured conditions keep the documented field semantics on a real catalog', async () => {
  const { root, catalog } = await openCatalog('fields');
  try {
    await ingest(catalog, [
      {
        title: 'Cafe\u0301 study',
        author: [{ literal: 'Cafe\u0301 Institut' }],
        issued: { 'date-parts': [[2020, 5]] },
        type: 'article-journal',
        DOI: '10.1000/nfd',
      },
      {
        title: 'Cafe study',
        author: [{ family: 'Cafe', given: 'Plain' }],
        issued: { 'date-parts': [[2020]] },
        type: 'article-journal',
      },
      {
        title: '机构甲的实验',
        author: [{ literal: '中国科学院计算技术研究所' }],
        issued: { 'date-parts': [[2021]] },
        type: 'article-journal',
      },
      {
        title: 'Zhang San report',
        author: [{ family: 'Zhang', given: 'San' }],
        issued: { 'date-parts': [[2022]] },
        type: 'thesis',
      },
      {
        title: '异常作者条目',
        author: ['字符串作者', 42, null, { literal: '有效机构' }],
        issued: { 'date-parts': [[2023]] },
        type: 'dataset',
      },
      {
        title: '仅编辑者',
        editor: [{ family: 'Editor', given: 'Only' }],
        issued: { 'date-parts': [[2020]] },
        type: 'book',
      },
      {
        title: '区间日期',
        issued: {
          'date-parts': [
            [2019, 4],
            [2021, 8],
          ],
        },
        type: 'report',
      },
      { title: '字面日期', issued: { literal: '2020-05-01' }, type: 'webpage' },
      { title: '原始日期', issued: { raw: '2020-05-01' }, type: 'software' },
      { title: '文本年份', issued: { 'date-parts': [['2020']] }, type: 'dataset' },
      { title: '空白作者', author: [{ literal: '\t\u3000' }, { family: '\n' }] },
      { title: '完成率 100% 的研究', issued: { 'date-parts': [[2024]] }, type: 'article-journal' },
      { title: 'snake_case 变量名', issued: { 'date-parts': [[2024]] }, type: 'article-journal' },
      { title: '含"引号"的标题', issued: { 'date-parts': [[2024]] }, type: 'article-journal' },
    ]);

    const cases: { name: string; where: Node; expected: string[] }[] = [
      {
        name: 'combining accent folds to the normalized needle',
        where: leaf('title', 'contains', 'café'),
        expected: ['Cafe\u0301 study'],
      },
      {
        name: 'the plain needle does not match the accented title',
        where: leaf('title', 'contains', 'cafe'),
        expected: ['Cafe study'],
      },
      {
        name: 'an institution literal is a usable author value',
        where: leaf('author', 'contains', 'café institut'),
        expected: ['Cafe\u0301 study'],
      },
      {
        name: 'a chinese institution is matched by its literal name',
        where: leaf('author', 'contains', '计算技术研究所'),
        expected: ['机构甲的实验'],
      },
      {
        name: 'a title word never satisfies an author condition',
        where: leaf('author', 'contains', '机构'),
        expected: ['异常作者条目'],
      },
      {
        name: 'family and given are joined by one space',
        where: leaf('author', 'equals', 'Zhang San'),
        expected: ['Zhang San report'],
      },
      {
        name: 'a name is never concatenated without the separating space',
        where: leaf('author', 'contains', 'ZhangSan'),
        expected: [],
      },
      {
        name: 'author entries that are not objects are ignored',
        where: leaf('author', 'contains', '字符串作者'),
        expected: [],
      },
      {
        name: 'a valid author next to broken entries still counts',
        where: leaf('author', 'equals', '有效机构'),
        expected: ['异常作者条目'],
      },
      {
        name: 'editors are not read as authors',
        where: leaf('author', 'exists', false),
        expected: [
          '仅编辑者',
          '区间日期',
          '字面日期',
          '原始日期',
          '文本年份',
          '空白作者',
          '完成率 100% 的研究',
          'snake_case 变量名',
          '含"引号"的标题',
        ],
      },
      {
        name: 'every declared author counts as present',
        where: leaf('author', 'exists', true),
        expected: [
          'Cafe\u0301 study',
          'Cafe study',
          '机构甲的实验',
          'Zhang San report',
          '异常作者条目',
        ],
      },
      {
        name: 'a complete date contributes its first year',
        where: leaf('issuedYear', 'equals', 2020),
        expected: ['Cafe\u0301 study', 'Cafe study', '仅编辑者'],
      },
      {
        name: 'a date interval uses its first endpoint',
        where: leaf('issuedYear', 'equals', 2019),
        expected: ['区间日期'],
      },
      {
        name: 'an interval end point is never used as the year',
        where: leaf('issuedYear', 'equals', 2021),
        expected: ['机构甲的实验'],
      },
      {
        name: 'a later year bound keeps the earlier entries out',
        where: leaf('issuedYear', 'gte', 2022),
        expected: [
          'Zhang San report',
          '异常作者条目',
          '完成率 100% 的研究',
          'snake_case 变量名',
          '含"引号"的标题',
        ],
      },
      {
        name: 'literal, raw and textual dates have no recognizable year',
        where: leaf('issuedYear', 'exists', false),
        expected: ['字面日期', '原始日期', '文本年份', '空白作者'],
      },
      {
        name: 'a csl type is compared as an exact value',
        where: leaf('type', 'equals', 'thesis'),
        expected: ['Zhang San report'],
      },
      {
        name: 'a percent sign is a literal character',
        where: leaf('title', 'contains', '%'),
        expected: ['完成率 100% 的研究'],
      },
      {
        name: 'an underscore is a literal character',
        where: leaf('title', 'contains', '_'),
        expected: ['snake_case 变量名'],
      },
      {
        name: 'a quote is a literal character',
        where: leaf('title', 'contains', '"'),
        expected: ['含"引号"的标题'],
      },
      {
        name: 'an all group requires every condition',
        where: group('all', [leaf('author', 'exists', true), leaf('issuedYear', 'gte', 2022)]),
        expected: ['Zhang San report', '异常作者条目'],
      },
      {
        name: 'an any group accepts a single condition',
        where: group('any', [
          leaf('title', 'contains', 'café'),
          leaf('author', 'contains', 'Zhang San'),
        ]),
        expected: ['Cafe\u0301 study', 'Zhang San report'],
      },
      {
        name: 'nested groups keep their own semantics',
        where: group('all', [
          group('any', [leaf('title', 'contains', '100%'), leaf('author', 'contains', '有效机构')]),
          leaf('issuedYear', 'exists', true),
        ]),
        expected: ['完成率 100% 的研究', '异常作者条目'],
      },
      {
        name: 'four nested groups stay inside the declared depth',
        where: group('all', [
          group('all', [group('all', [group('all', [leaf('title', 'contains', 'Zhang')])])]),
        ]),
        expected: ['Zhang San report'],
      },
    ];

    for (const entry of cases) {
      const result = search(catalog, entry.where, { limit: 100 });
      expect(titles(result), entry.name).toEqual([...entry.expected].sort());
    }
    expect(search(catalog, undefined, { limit: 1 }).scope).toBe('catalog');
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('sorting is deterministic, keeps unusable years last and pages without gaps', async () => {
  const { root, catalog } = await openCatalog('sorting');
  try {
    await ingest(catalog, [
      { title: 'Alpha 2020', issued: { 'date-parts': [[2020]] } },
      { title: 'Beta 2020', issued: { 'date-parts': [[2020]] } },
      { title: 'Gamma 2021', issued: { 'date-parts': [[2021]] } },
      { title: 'Delta unknown', issued: { literal: '2020-05-01' } },
    ]);
    const ascending = search(catalog, undefined, {
      limit: 100,
      sort: { field: 'issuedYear', direction: 'asc' },
    }).sources.map((source) => source.metadata.title);
    expect(ascending.slice(0, 2).sort()).toEqual(['Alpha 2020', 'Beta 2020']);
    expect(ascending[2]).toBe('Gamma 2021');
    expect(ascending[3]).toBe('Delta unknown');
    const descending = search(catalog, undefined, {
      limit: 100,
      sort: { field: 'issuedYear', direction: 'desc' },
    }).sources.map((source) => source.metadata.title);
    expect(descending[0]).toBe('Gamma 2021');
    expect(descending.slice(1, 3).sort()).toEqual(['Alpha 2020', 'Beta 2020']);
    expect(descending[3]).toBe('Delta unknown');
    expect(
      search(catalog, undefined, {
        limit: 100,
        sort: { field: 'issuedYear', direction: 'asc' },
      }).sources.map((source) => source.id),
    ).toEqual(
      search(catalog, undefined, {
        limit: 100,
        sort: { field: 'issuedYear', direction: 'asc' },
      }).sources.map((source) => source.id),
    );
    expect(
      search(catalog, undefined, {
        limit: 100,
        sort: { field: 'title', direction: 'asc' },
      }).sources.map((source) => source.metadata.title),
    ).toEqual(['Alpha 2020', 'Beta 2020', 'Delta unknown', 'Gamma 2021']);
    expect(
      search(catalog, undefined, {
        limit: 100,
        sort: { field: 'title', direction: 'desc' },
      }).sources.map((source) => source.metadata.title),
    ).toEqual(['Gamma 2021', 'Delta unknown', 'Beta 2020', 'Alpha 2020']);

    const first = search(catalog, undefined, {
      limit: 1,
      sort: { field: 'issuedYear', direction: 'asc' },
    });
    expect(first.nextOffset).toBe(1);
    const paged: string[] = first.sources.map((source) => source.metadata.title);
    let offset = first.nextOffset as number;
    const revision = first.libraryRevision;
    for (;;) {
      const page = search(catalog, undefined, {
        limit: 1,
        offset,
        observedLibraryRevision: revision,
        sort: { field: 'issuedYear', direction: 'asc' },
      });
      paged.push(...page.sources.map((source) => source.metadata.title));
      if (page.nextOffset === undefined) break;
      offset = page.nextOffset;
    }
    expect(paged).toEqual(ascending);
    expect(new Set(paged).size).toBe(paged.length);
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('filtering happens before paging and a changed library invalidates the observed revision', async () => {
  const { root, catalog } = await openCatalog('paging');
  try {
    await ingest(catalog, [
      { title: 'keep one' },
      { title: 'drop one' },
      { title: 'keep two' },
      { title: 'drop two' },
      { title: 'drop three' },
    ]);
    const where = leaf('title', 'contains', 'keep');
    const first = search(catalog, where, { limit: 1 });
    expect(first.sources).toHaveLength(1);
    const firstSource = firstOf(first.sources);
    expect(firstSource.metadata.title).toContain('keep');
    const nextOffset = first.nextOffset ?? 0;
    expect(nextOffset).toBe(1);
    const second = search(catalog, where, {
      limit: 1,
      offset: nextOffset,
      observedLibraryRevision: first.libraryRevision,
    });
    expect(second.sources).toHaveLength(1);
    expect(firstOf(second.sources).metadata.title).toContain('keep');
    expect(second.nextOffset).toBeUndefined();
    expect(titles(search(catalog, where, { limit: 100 }))).toEqual(['keep one', 'keep two']);
    expect(() => search(catalog, where, { limit: 1, offset: 1 })).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );

    const named = search(catalog, where, { limit: 100 }).sources.find(
      (source) => source.metadata.title === 'keep one',
    );
    if (!named) throw new Error('missing keep one');
    const target = catalog.get(named.id);
    catalog.update({
      sourceId: target.id,
      revision: target.revision,
      metadata: { ...target.metadata, title: 'keep one revised' },
      tags: target.tags,
      collectionIds: target.collectionIds,
      relatedIds: target.relatedIds,
    });
    expect(catalog.status().revision).not.toBe(first.libraryRevision);
    expect(() =>
      search(catalog, where, {
        limit: 1,
        offset: nextOffset,
        observedLibraryRevision: first.libraryRevision,
      }),
    ).toThrow(expect.objectContaining({ code: 'contentChanged' }));
    const refreshed = search(catalog, where, { limit: 100 });
    expect(titles(refreshed)).toEqual(['keep one revised', 'keep two']);
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('invalid or oversized definitions are refused as a whole', async () => {
  const { root, catalog } = await openCatalog('refusals');
  try {
    await ingest(catalog, [{ title: 'Alpha' }, { title: 'Beta' }]);
    const refused: { name: string; where: Node; code: string }[] = [
      {
        name: 'an unknown field is not a wider query',
        where: leaf('author.name', 'contains', 'Alpha'),
        code: 'invalidRequest',
      },
      {
        name: 'an unsupported operator for the field is refused',
        where: leaf('title', 'gte', 2020),
        code: 'invalidRequest',
      },
      {
        name: 'a wrong value type is refused',
        where: leaf('issuedYear', 'equals', '2020'),
        code: 'invalidRequest',
      },
      {
        name: 'a group without a kind is refused',
        where: { conditions: [leaf('title', 'contains', 'Alpha')] } as unknown as Node,
        code: 'invalidRequest',
      },
      {
        name: 'a condition without an operator is refused',
        where: { field: 'title', value: 'Alpha' } as unknown as Node,
        code: 'invalidRequest',
      },
      {
        name: 'a fifth nested group is refused',
        where: group('all', [
          group('all', [
            group('all', [group('all', [group('all', [leaf('title', 'contains', 'x')])])]),
          ]),
        ]),
        code: 'invalidRequest',
      },
      {
        name: 'more than the allowed condition nodes are refused',
        where: group(
          'all',
          Array.from({ length: 64 }, () => leaf('title', 'contains', 'a')),
        ),
        code: 'resourceLimit',
      },
      {
        name: 'a definition beyond the byte budget is refused',
        where: group(
          'all',
          Array.from({ length: 40 }, () => leaf('title', 'contains', 'x'.repeat(500))),
        ),
        code: 'resourceLimit',
      },
    ];
    for (const entry of refused) {
      expect(() => search(catalog, entry.where, { limit: 10 }), entry.name).toThrow(
        expect.objectContaining({ code: entry.code }),
      );
    }
    expect(() => search(catalog, leaf('collectionId', 'has', randomUUID()), { limit: 10 })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(titles(search(catalog, undefined, { limit: 10 }))).toEqual(['Alpha', 'Beta']);
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('collection existence queries preserve unknown membership diagnostics', async () => {
  const { profile, catalog } = await openCatalog('unknown-membership');
  try {
    await ingest(catalog, [{ title: 'Unknown collection source' }]);
    const source = firstOf(catalog.list({ limit: 1 }).sources);
    const database = new Database(join(profile, 'library', 'library.sqlite'));
    try {
      database
        .prepare('UPDATE sources SET value=? WHERE id=?')
        .run(JSON.stringify({ ...source, collectionIds: [randomUUID()] }), source.id);
    } finally {
      database.close();
    }
    for (const value of [false, true])
      expect(() => search(catalog, leaf('collectionId', 'exists', value))).toThrow(
        expect.objectContaining({ code: 'notFound' }),
      );
  } finally {
    await catalog.close();
  }
});

test('read and write permissions gate searching and saved search changes', async () => {
  const { root, catalog } = await openCatalog('permissions');
  try {
    await ingest(catalog, [{ title: 'Alpha' }]);
    const libraryId = catalog.status().id;
    const searchId = randomUUID();
    const saveInput = {
      libraryId,
      searchId,
      requestId: randomUUID(),
      expectedRevision: 0,
      name: 'Alpha only',
      definition: definition(leaf('title', 'contains', 'Alpha')),
    };
    catalog.grant({ read: false, write: false, send: false, autoBackup: false });
    expect(() => search(catalog, leaf('title', 'contains', 'Alpha'))).toThrow(
      expect.objectContaining({ code: 'permissionDenied' }),
    );
    expect(() => catalog.savedSearches({ libraryId })).toThrow(
      expect.objectContaining({ code: 'permissionDenied' }),
    );
    expect(() => catalog.saveSearch(saveInput, actor)).toThrow(
      expect.objectContaining({ code: 'permissionDenied' }),
    );
    catalog.grant({ read: true, write: false, send: false, autoBackup: false });
    expect(search(catalog, leaf('title', 'contains', 'Alpha')).sources).toHaveLength(1);
    expect(catalog.savedSearches({ libraryId }).searches).toEqual([]);
    expect(() => catalog.saveSearch(saveInput, actor)).toThrow(
      expect.objectContaining({ code: 'permissionDenied' }),
    );
    expect(() =>
      catalog.deleteSavedSearch(
        { libraryId, searchId, requestId: randomUUID(), expectedRevision: 1 },
        actor,
      ),
    ).toThrow(expect.objectContaining({ code: 'permissionDenied' }));
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    expect(catalog.saveSearch(saveInput, actor)).toMatchObject({
      state: 'committed',
      revision: 1,
    });
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('a saved search request stays frozen to its first input and its own kind', async () => {
  const { root, catalog } = await openCatalog('receipts');
  try {
    await ingest(catalog, [{ title: 'Alpha' }, { title: 'Beta' }]);
    const libraryId = catalog.status().id;
    const source = firstOf(search(catalog, undefined, { limit: 10 }).sources);
    const searchId = randomUUID();
    const requestId = randomUUID();
    const create = {
      libraryId,
      searchId,
      requestId,
      expectedRevision: 0,
      name: 'Alpha only',
      definition: definition(leaf('title', 'contains', 'Alpha')),
    };
    const receipt = catalog.saveSearch(create, actor);
    expect(receipt).toMatchObject({
      libraryId,
      searchId,
      requestId,
      operation: 'save',
      state: 'committed',
      revision: 1,
    });
    const libraryRevision = catalog.status().revision;
    expect(catalog.saveSearch(create, actor)).toEqual(receipt);
    expect(catalog.status().revision).toBe(libraryRevision);
    expect(catalog.savedSearch({ libraryId, searchId }).revision).toBe(1);
    expect(() => catalog.saveSearch({ ...create, name: 'Another name' }, actor)).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    expect(catalog.savedSearch({ libraryId, searchId }).name).toBe('Alpha only');
    expect(() =>
      catalog.deleteSavedSearch({ libraryId, searchId, requestId, expectedRevision: 1 }, actor),
    ).toThrow(expect.objectContaining({ code: 'invalidRequest' }));
    expect(catalog.savedSearch({ libraryId, searchId }).revision).toBe(1);

    const organizeRequest = randomUUID();
    const organized = catalog.organize({
      libraryId,
      requestId: organizeRequest,
      changes: [{ sourceId: source.id, revision: source.revision, tags: ['kept'] }],
    });
    expect(organized.state).toBe('committed');
    expect(catalog.organizationResult({ libraryId, requestId: organizeRequest }).outcome).toEqual(
      organized,
    );
    expect(() => catalog.saveSearch({ ...create, requestId: organizeRequest }, actor)).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    expect(() => catalog.searchResult({ libraryId, requestId: organizeRequest })).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    expect(() => catalog.organizationResult({ libraryId, requestId })).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    expect(() => catalog.commitResult({ libraryId, requestId })).toThrow(
      expect.objectContaining({ code: 'invalidRequest' }),
    );
    expect(catalog.searchResult({ libraryId, requestId }).outcome).toEqual(receipt);
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('deleting a saved search does not bring it back', async () => {
  const { root, catalog } = await openCatalog('deletion');
  try {
    await ingest(catalog, [{ title: 'Alpha' }]);
    const libraryId = catalog.status().id;
    const searchId = randomUUID();
    const createRequest = randomUUID();
    const create = {
      libraryId,
      searchId,
      requestId: createRequest,
      expectedRevision: 0,
      name: 'Alpha only',
      definition: definition(leaf('title', 'contains', 'Alpha')),
    };
    expect(catalog.saveSearch(create, actor)).toMatchObject({ state: 'committed', revision: 1 });
    expect(
      catalog.deleteSavedSearch(
        { libraryId, searchId, requestId: randomUUID(), expectedRevision: 1 },
        actor,
      ),
    ).toMatchObject({ state: 'committed', operation: 'delete', revision: 2 });
    expect(() => catalog.savedSearch({ libraryId, searchId })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(catalog.savedSearches({ libraryId }).searches).toEqual([]);
    expect(catalog.searchResult({ libraryId, requestId: createRequest }).outcome).toMatchObject({
      state: 'committed',
      revision: 1,
    });
    expect(catalog.saveSearch(create, actor)).toMatchObject({ state: 'committed', revision: 1 });
    expect(() => catalog.savedSearch({ libraryId, searchId })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(catalog.saveSearch({ ...create, requestId: randomUUID() }, actor)).toMatchObject({
      state: 'rejected',
    });
    expect(() => catalog.savedSearch({ libraryId, searchId })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(search(catalog, undefined, { limit: 10 }).sources).toHaveLength(1);
  } finally {
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('a restored copy keeps the backup definition under a new identity and refuses the old request', async () => {
  const { root, catalog } = await openCatalog('restore');
  let copy: LiteratureCatalog | undefined;
  try {
    await ingest(catalog, [{ title: 'Alpha' }, { title: 'Beta' }]);
    const libraryId = catalog.status().id;
    const searchId = randomUUID();
    const createRequest = randomUUID();
    const original = definition(leaf('title', 'contains', 'Alpha'));
    const corrected = definition(leaf('title', 'contains', 'Beta'));
    expect(
      catalog.saveSearch(
        {
          libraryId,
          searchId,
          requestId: createRequest,
          expectedRevision: 0,
          name: 'Original',
          definition: original,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed', revision: 1 });
    const backup = await catalog.backup();
    expect(
      catalog.saveSearch(
        {
          libraryId,
          searchId,
          requestId: randomUUID(),
          expectedRevision: 1,
          name: 'Corrected',
          definition: corrected,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed', revision: 2 });

    const restored = await catalog.restore(backup.id, join(root, 'restored'));
    copy = new LiteratureCatalog(restored.directory, () => {});
    await copy.initialize();
    const copyId = copy.status().id;
    expect(copyId).not.toBe(libraryId);
    expect(copy.status().read).toBe(true);
    expect(copy.status().write).toBe(false);
    expect(() => copy?.search({ libraryId, definition: original, limit: 10 })).toThrow(
      expect.objectContaining({ code: 'instanceMismatch' }),
    );
    expect(copy.savedSearch({ libraryId: copyId, searchId })).toMatchObject({
      revision: 1,
      name: 'Original',
      definition: original,
    });
    expect(
      copy
        .search({ libraryId: copyId, definition: original, limit: 10 })
        .sources.map((source) => source.metadata.title),
    ).toEqual(['Alpha']);
    expect(() =>
      copy?.saveSearch(
        {
          libraryId: copyId,
          searchId,
          requestId: randomUUID(),
          expectedRevision: 1,
          name: 'Copy edit',
          definition: corrected,
        },
        actor,
      ),
    ).toThrow(expect.objectContaining({ code: 'permissionDenied' }));
    expect(
      copy.searchResult({ libraryId: copyId, requestId: createRequest }).outcome,
    ).toMatchObject({
      state: 'notFound',
    });
    copy.grant({ read: true, write: true, send: false, autoBackup: false });
    expect(
      copy.saveSearch(
        {
          libraryId: copyId,
          searchId,
          requestId: randomUUID(),
          expectedRevision: 1,
          name: 'Copy edit',
          definition: corrected,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed', revision: 2 });
    expect(copy.savedSearch({ libraryId: copyId, searchId }).definition).toEqual(corrected);
    expect(catalog.savedSearch({ libraryId, searchId })).toMatchObject({
      revision: 2,
      name: 'Corrected',
      definition: corrected,
    });
  } finally {
    await copy?.close();
    await catalog.close();
    await rm(root, { recursive: true });
  }
});

test('a real v8 library upgrades and keeps its pre-migration copy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-search-protection-v8-'));
  const profile = join(root, 'profile');
  const libraryId = 'synthetic-v8-library';
  const legacyGrants = { read: true, write: false, send: false, autoBackup: false };
  const source = {
    id: 'synthetic-v8-source',
    metadata: {
      title: '升级前的旧库题录',
      type: 'article-journal',
      'citation-key': 'LegacyV8Key',
      extension: { nested: ['原值', { retained: true }] },
    },
    version: 'published',
    revision: 4,
    tags: ['legacy'],
    collectionIds: [],
    relatedIds: [],
    origins: ['synthetic-v8'],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-02T00:00:00.000Z',
    metadataOrigin: 'provided',
    attachmentState: 'unavailable',
    analysisState: 'scoreOnly',
  };
  const note = {
    id: randomUUID(),
    sourceId: source.id,
    title: '升级前笔记',
    revision: 1,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    createdBy: actor,
    updatedBy: actor,
  };
  const noteFile = `${randomUUID()}.md`;
  const registration = { libraryId, requestId: randomUUID(), label: '升级前原值来源' };
  const instanceId = randomUUID();
  const originalRecord = {
    identity: { instanceId, libraryLocator: 'users/local', objectKey: 'V8SOURCE' },
    schemaVersion: 'v8-synthetic',
    itemType: 'journalArticle',
    fields: { title: '升级前原始题名', extra: '保留未知原值' },
    creators: [],
    relations: {},
  };
  const originalIdentity = JSON.stringify([
    instanceId,
    originalRecord.identity.libraryLocator,
    originalRecord.identity.objectKey,
  ]);
  const noteText = '# 升级前笔记\n\n保留正文。\n';
  const summary = {
    id: randomUUID(),
    sourceId: source.id,
    revision: 1,
    purpose: { kind: 'general' },
    method: { graphId: 'synthetic', version: '1', packageVersion: 'test', runnerVersion: 'test' },
    mode: 'score_only',
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    createdBy: actor,
    updatedBy: actor,
  };
  const migrationsFolder = join(root, 'v8-migrations');
  const original = new URL('../../packages/library/src/migrations/', import.meta.url);
  const journal = JSON.parse(await readFile(new URL('meta/_journal.json', original), 'utf8'));
  const entries = journal.entries.slice(0, 8) as { tag: string }[];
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
      put.run('grants', JSON.stringify(legacyGrants));
      put.run('revision', '11');
      database
        .prepare('INSERT INTO sources(id,doi,version,value) VALUES(?,?,?,?)')
        .run(source.id, null, source.version, JSON.stringify(source));
      database
        .prepare('INSERT INTO citation_keys(sourceId,normalized,value,pinned) VALUES(?,?,?,?)')
        .run(source.id, 'formalv8key', 'FormalV8Key', 1);
      database
        .prepare('INSERT INTO source_instances(id,requestId,request,label) VALUES(?,?,?,?)')
        .run(instanceId, registration.requestId, JSON.stringify(registration), registration.label);
      database
        .prepare('INSERT INTO original_records(identity,sourceId,value) VALUES(?,?,?)')
        .run(originalIdentity, source.id, JSON.stringify(originalRecord));
      database
        .prepare('INSERT INTO notes(id,sourceId,value,file,creation) VALUES(?,?,?,?,?)')
        .run(note.id, source.id, JSON.stringify(note), noteFile, 'synthetic-v8-creation');
      database
        .prepare('INSERT INTO note_versions(file,noteId,digest) VALUES(?,?,?)')
        .run(noteFile, note.id, createHash('sha256').update(noteText).digest('hex'));
      database
        .prepare('INSERT INTO analyses(id,sourceId,value) VALUES(?,?,?)')
        .run(summary.id, source.id, JSON.stringify(summary));
      database.pragma('user_version = 8');
    })();
  } finally {
    database.close();
  }

  await mkdir(join(profile, 'library', 'notes', note.id), { recursive: true });
  await writeFile(join(profile, 'library', 'notes', note.id, noteFile), noteText);

  const catalog = new LiteratureCatalog(profile, () => {});
  try {
    await catalog.initialize();
    expect(catalog.status()).toEqual({ id: libraryId, revision: 11, ...legacyGrants });
    expect(catalog.get(source.id)).toEqual(source);
    expect(catalog.record({ libraryId, sourceId: source.id }).citationKey).toMatchObject({
      value: 'FormalV8Key',
      pinned: true,
    });
    expect(catalog.record({ libraryId, sourceId: source.id }).originals).toEqual([originalRecord]);
    expect((await catalog.note({ libraryId, noteId: note.id })).content).toBe(noteText);
    expect(catalog.analyses({ libraryId }).analyses).toEqual([summary]);
    expect(catalog.savedSearches({ libraryId }).searches).toEqual([]);
    catalog.grant({ ...legacyGrants, write: true });
    const searchId = randomUUID();
    const saved = definition(leaf('title', 'contains', '旧库'));
    expect(
      catalog.saveSearch(
        {
          libraryId,
          searchId,
          requestId: randomUUID(),
          expectedRevision: 0,
          name: 'Upgraded search',
          definition: saved,
        },
        actor,
      ),
    ).toMatchObject({ state: 'committed', revision: 1 });
    await catalog.close();
    const reopened = new LiteratureCatalog(profile, () => {});
    await reopened.initialize();
    expect(reopened.savedSearch({ libraryId, searchId })).toMatchObject({
      revision: 1,
      name: 'Upgraded search',
      definition: saved,
    });
    await reopened.close();

    for (const [filename, version] of [
      ['library.sqlite', 13],
      ['before-migration-v8.sqlite', 8],
    ] as const) {
      const check = new Database(join(profile, 'library', filename), {
        readonly: true,
        fileMustExist: true,
      });
      try {
        expect(check.pragma('user_version', { simple: true })).toBe(version);
        expect(check.pragma('quick_check', { simple: true })).toBe('ok');
        expect(check.prepare("SELECT value FROM meta WHERE key='identity'").get().value).toBe(
          libraryId,
        );
        expect(
          JSON.parse(check.prepare('SELECT value FROM sources WHERE id=?').get(source.id).value),
        ).toEqual(source);
        expect(
          JSON.parse(
            check
              .prepare('SELECT value FROM original_records WHERE identity=?')
              .get(originalIdentity).value,
          ),
        ).toEqual(originalRecord);
        expect(
          check.prepare('SELECT value,pinned FROM citation_keys WHERE sourceId=?').get(source.id),
        ).toEqual({ value: 'FormalV8Key', pinned: 1 });
        expect(
          JSON.parse(check.prepare('SELECT value FROM notes WHERE id=?').get(note.id).value),
        ).toEqual(note);
        expect(
          JSON.parse(check.prepare('SELECT value FROM analyses WHERE id=?').get(summary.id).value),
        ).toEqual(summary);
      } finally {
        check.close();
      }
    }
    const migrated = new Database(join(profile, 'library', 'library.sqlite'), {
      readonly: true,
      fileMustExist: true,
    });
    try {
      expect(
        migrated.prepare("SELECT name FROM sqlite_master WHERE name='saved_searches'").get(),
      ).toBeDefined();
    } finally {
      migrated.close();
    }
  } finally {
    await rm(root, { recursive: true });
  }
});
