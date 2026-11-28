import { OperationError } from '@scholoom/protocol/core';
import {
  type CatalogCondition,
  catalogSearchLimits,
  checkCatalogQuery,
  type CatalogQuery as Definition,
  type LibraryInputs,
  type LibraryOutputs,
  type LibrarySearchInputs,
  type LibrarySearchOutputs,
  type LibrarySource,
  validateLibrarySearch,
} from '@scholoom/protocol/library';
import { and, asc, desc, eq, or, type SQL, sql } from 'drizzle-orm';
import { activeCollection, readCollection, visibleCollectionIds } from './collection-state.js';
import type { LibraryStore } from './record-receipts.js';
import * as tables from './schema.js';

export const attachmentStateExpression = (source: SQL) =>
  sql<string>`CASE WHEN EXISTS (SELECT 1 FROM attachments WHERE sourceId = ${source} AND active = 1 AND scholoom_search_check()) THEN 'recorded' ELSE 'unavailable' END`;
export const analysisStateExpression = (source: SQL) =>
  sql<string>`CASE WHEN EXISTS (SELECT 1 FROM analyses WHERE sourceId = ${source} AND active = 1 AND scholoom_search_check() AND json_extract(value,'$.mode') = 'full') THEN 'generated' WHEN EXISTS (SELECT 1 FROM analyses WHERE sourceId = ${source} AND active = 1 AND scholoom_search_check() AND value IS NOT NULL) THEN 'scoreOnly' ELSE 'notGenerated' END`;
const column = sql`${tables.sources.id}`;
const value = tables.sources.value;
const textField = (path: string) =>
  sql`CASE WHEN json_type(${value},${path}) = 'text' THEN scholoom_search_text(json_extract(${value},${path})) END`;
const year = sql`CASE WHEN json_type(${value},'$.metadata.issued."date-parts"[0][0]') = 'integer' AND json_extract(${value},'$.metadata.issued."date-parts"[0][0]') BETWEEN 1 AND 9999 THEN json_extract(${value},'$.metadata.issued."date-parts"[0][0]') END`;
const authorObject = sql`CASE WHEN author.type = 'object' THEN author.value ELSE '{}' END`;
const authorPart = (path: string) =>
  sql`CASE WHEN json_type(${authorObject},${path}) = 'text' THEN scholoom_search_text(json_extract(${authorObject},${path})) END`;
const author = sql`CASE WHEN author.type = 'object' THEN coalesce(${authorPart('$.literal')},trim(coalesce(${authorPart('$.family')},'') || ' ' || coalesce(${authorPart('$.given')},''))) END`;
const authorRows = sql`json_each(CASE WHEN json_type(${value},'$.metadata.author') = 'array' THEN json_extract(${value},'$.metadata.author') ELSE '[]' END) AS author`;

type Store = {
  database(): LibraryStore;
  access(libraryId: string): void;
  revision(): number;
};
export class CatalogQuery {
  constructor(private readonly store: Store) {}
  private deadline: number | undefined;
  private withinBudget<T>(read: () => T): T {
    this.deadline = performance.now() + 250;
    try {
      return read();
    } finally {
      this.deadline = undefined;
    }
  }
  checkBudget(): number {
    if (this.deadline !== undefined && performance.now() >= this.deadline)
      throw new OperationError('resourceLimit', '查询计算量超过本次预算，请缩小条件。');
    return 1;
  }
  fold(value: unknown): string | null {
    this.checkBudget();
    return typeof value === 'string' ? value.normalize('NFC').toLowerCase() : null;
  }
  text(value: unknown): string | null {
    this.checkBudget();
    return typeof value === 'string' && value.trim() ? value : null;
  }
  private get db() {
    return this.store.database();
  }
  checkCollections(definition: Definition): void {
    checkCatalogQuery(definition);
    const pending: CatalogCondition[] = definition.where ? [definition.where] : [];
    while (pending.length) {
      const condition = pending.pop();
      if (!condition) continue;
      if ('conditions' in condition && condition.conditions) pending.push(...condition.conditions);
      else if (condition.field === 'collectionId' && condition.operator === 'has')
        readCollection(this.db, String(condition.value));
    }
  }
  private predicate(condition: CatalogCondition): SQL {
    if ('conditions' in condition && condition.conditions)
      return (
        (condition.kind === 'all' ? and : or)(
          ...condition.conditions.map((item) => this.predicate(item)),
        ) ?? sql`1`
      );
    const { field, operator, value: needle } = condition;
    if (!field || !operator || needle === undefined)
      throw new OperationError('invalidRequest', '查询条件不完整。');
    if (field === 'collectionId' && operator === 'exists') {
      const membership = sql`EXISTS (SELECT 1 FROM json_each(${value}, '$.collectionIds') AS membership WHERE scholoom_search_check() AND ${activeCollection(sql`membership.value`)})`;
      const missing = sql`EXISTS (SELECT 1 FROM json_each(${value}, '$.collectionIds') AS membership WHERE scholoom_search_check() AND NOT EXISTS (SELECT 1 FROM collections WHERE id = membership.value))`;
      // Keep unknown members in either page so the existing projection reports the damaged record.
      return sql`(${missing} OR (${needle ? membership : sql`NOT ${membership}`}))`;
    }
    if (field === 'collectionId' || field === 'tag') {
      const path = field === 'collectionId' ? '$.collectionIds' : '$.tags';
      return sql`EXISTS (SELECT 1 FROM json_each(json_extract(${value},${path})) WHERE scholoom_search_check() AND value = ${needle})`;
    }
    const expression =
      field === 'issuedYear'
        ? year
        : field === 'version'
          ? sql`${tables.sources.version}`
          : field === 'attachmentState'
            ? attachmentStateExpression(column)
            : field === 'analysisState'
              ? analysisStateExpression(column)
              : field === 'author'
                ? author
                : textField(
                    field === 'doi'
                      ? '$.metadata.DOI'
                      : field === 'type'
                        ? '$.metadata.type'
                        : '$.metadata.title',
                  );
    let comparison: SQL;
    if (operator === 'exists')
      comparison = needle
        ? sql`(${expression} IS NOT NULL AND length(trim(${expression})) > 0)`
        : sql`(${expression} IS NULL OR length(trim(${expression})) = 0)`;
    else if (operator === 'gte') comparison = sql`${expression} >= ${needle}`;
    else if (operator === 'lte') comparison = sql`${expression} <= ${needle}`;
    else if (
      field === 'issuedYear' ||
      field.endsWith('State') ||
      field === 'version' ||
      field === 'type'
    )
      comparison = sql`${expression} = ${needle}`;
    else
      comparison =
        operator === 'contains'
          ? sql`instr(scholoom_search_fold(${expression}),scholoom_search_fold(${needle})) > 0`
          : sql`scholoom_search_fold(${expression}) = scholoom_search_fold(${needle})`;
    if (field !== 'author') return comparison;
    if (operator === 'exists')
      return needle
        ? sql`EXISTS (SELECT 1 FROM ${authorRows} WHERE scholoom_search_check() AND ${author} IS NOT NULL AND length(trim(${author})) > 0)`
        : sql`NOT EXISTS (SELECT 1 FROM ${authorRows} WHERE scholoom_search_check() AND ${author} IS NOT NULL AND length(trim(${author})) > 0)`;
    return sql`EXISTS (SELECT 1 FROM ${authorRows} WHERE ${comparison})`;
  }
  private page(
    definition: Definition,
    offset: number,
    limit: number,
    legacy?: LibraryInputs['library.list'],
    headerBytes = 128,
  ): LibraryOutputs['library.list'] {
    const quick = legacy?.query ?? definition.quickText;
    const quickExpression = sql`json_extract(${value},'$.metadata.title') || ' ' || coalesce(${tables.sources.doi},'')`;
    const quickPredicate = quick
      ? legacy
        ? sql`instr(lower(${quickExpression}),lower(${quick})) > 0`
        : sql`instr(scholoom_search_fold(${quickExpression}),scholoom_search_fold(${quick})) > 0`
      : undefined;
    const fields = {
      title: sql`scholoom_search_fold(${textField('$.metadata.title')})`,
      issuedYear: year,
      createdAt: textField('$.createdAt'),
      updatedAt: textField('$.updatedAt'),
    };
    const sort = definition.sort ?? { field: 'updatedAt', direction: 'desc' };
    const primary = fields[sort.field];
    const rows = this.db
      .select()
      .from(tables.sources)
      .where(
        and(
          eq(tables.sources.active, true),
          this.deadline === undefined ? undefined : sql`scholoom_search_check()`,
          quickPredicate,
          definition.where ? this.predicate(definition.where) : undefined,
          legacy?.collectionId
            ? sql`EXISTS (SELECT 1 FROM json_each(json_extract(${value},'$.collectionIds')) WHERE value=${legacy.collectionId})`
            : undefined,
          legacy?.tag
            ? sql`EXISTS (SELECT 1 FROM json_each(json_extract(${value},'$.tags')) WHERE value=${legacy.tag})`
            : undefined,
        ),
      )
      .orderBy(
        asc(sql`${primary} IS NULL`),
        sort.direction === 'asc' ? asc(primary) : desc(primary),
        desc(tables.sources.id),
      )
      .limit(limit + 1)
      .offset(offset)
      .all();
    const sources: LibrarySource[] = [];
    let bytes = headerBytes;
    for (const row of rows.slice(0, limit)) {
      this.checkBudget();
      const states = this.db
        .select({
          attachmentState: attachmentStateExpression(sql`${row.id}`),
          analysisState: analysisStateExpression(sql`${row.id}`),
        })
        .from(tables.sources)
        .where(eq(tables.sources.id, row.id))
        .get();
      if (!states) continue;
      const source = {
        ...row.value,
        collectionIds: visibleCollectionIds(this.db, row.value.collectionIds),
        attachmentState: states.attachmentState as LibrarySource['attachmentState'],
        analysisState: states.analysisState as LibrarySource['analysisState'],
      };
      const size = Buffer.byteLength(JSON.stringify(source)) + 1;
      if (bytes + size > catalogSearchLimits.pageBytes && (!legacy || sources.length)) {
        if (!sources.length)
          throw new OperationError('resourceLimit', '单条题录超过查询结果容量。');
        break;
      }
      sources.push(source);
      bytes += size;
    }
    return {
      sources,
      ...(rows.length > sources.length ? { nextOffset: offset + sources.length } : {}),
    };
  }
  list(input: LibraryInputs['library.list'], bounded: boolean): LibraryOutputs['library.list'] {
    const read = () => {
      if (input.collectionId) readCollection(this.db, input.collectionId);
      const result = this.page({ version: 1 }, input.offset ?? 0, input.limit ?? 25, input);
      this.checkBudget();
      return result;
    };
    return bounded ? this.withinBudget(read) : read();
  }
  search(input: LibrarySearchInputs['library.search']): LibrarySearchOutputs['library.search'] {
    return this.withinBudget(() => {
      this.store.access(input.libraryId);
      if (!validateLibrarySearch('library.search', 'params', input))
        throw new OperationError('invalidRequest', '查询参数无效。');
      this.checkCollections(input.definition);
      if ((input.offset ?? 0) > 0 && input.observedLibraryRevision === undefined)
        throw new OperationError('invalidRequest', '后续页需要原库修订。');
      const revision = this.store.revision();
      if (input.observedLibraryRevision !== undefined && input.observedLibraryRevision !== revision)
        throw new OperationError('contentChanged', '库内容已变化，请重新查询。');
      this.checkBudget();
      const headerBytes = Buffer.byteLength(
        JSON.stringify({
          libraryId: input.libraryId,
          libraryRevision: revision,
          scope: 'catalog',
          sources: [],
          nextOffset: Number.MAX_SAFE_INTEGER,
        }),
      );
      const result = this.page(
        input.definition,
        input.offset ?? 0,
        input.limit ?? 25,
        undefined,
        headerBytes,
      );
      this.checkBudget();
      this.store.access(input.libraryId);
      if (this.store.revision() !== revision)
        throw new OperationError('contentChanged', '查询期间库内容已变化。');
      return { ...result, libraryId: input.libraryId, libraryRevision: revision, scope: 'catalog' };
    });
  }
}
