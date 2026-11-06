import { failure } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type LibrarySearchInputs as Inputs,
  type LibrarySearchOutputs as Outputs,
  type SavedSearch,
  type SearchReceipt,
  validateLibrarySearch,
} from '@scholoom/protocol/library';
import { asc, eq } from 'drizzle-orm';
import type { CatalogQuery } from './catalog-query.js';
import { type LibraryStore, RecordReceipts } from './record-receipts.js';
import * as tables from './schema.js';

type Actor = CallContext['principal'];
type Store = {
  database(): LibraryStore;
  access(libraryId: string, write?: boolean): void;
  query(): CatalogQuery;
  advance(): void;
  notify(): void;
};
type Save = Inputs['library.saveSearch'];
type Delete = Inputs['library.deleteSavedSearch'];
export class SavedSearches {
  constructor(private readonly store: Store) {}
  private get db() {
    return this.store.database();
  }
  private check(method: keyof Inputs, input: { libraryId: string }, write = false) {
    this.store.access(input.libraryId, write);
    if (!validateLibrarySearch(method, 'params', input))
      throw new OperationError('invalidRequest', '保存搜索参数无效。');
  }
  list(input: Inputs['library.savedSearches']): Outputs['library.savedSearches'] {
    this.check('library.savedSearches', input);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.savedSearches)
      .where(eq(tables.savedSearches.active, true))
      .orderBy(asc(tables.savedSearches.id))
      .limit(limit + 1)
      .offset(offset)
      .all();
    const searches = rows.slice(0, limit).flatMap((row) =>
      row.value
        ? [
            {
              id: row.id,
              name: row.value.name,
              revision: row.revision,
              createdAt: row.value.createdAt,
              updatedAt: row.value.updatedAt,
              createdBy: row.value.createdBy,
              updatedBy: row.value.updatedBy,
            },
          ]
        : [],
    );
    return {
      libraryId: input.libraryId,
      searches,
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  get(input: Inputs['library.savedSearch']): SavedSearch {
    this.check('library.savedSearch', input);
    const row = this.db
      .select()
      .from(tables.savedSearches)
      .where(eq(tables.savedSearches.id, input.searchId))
      .get();
    if (!row?.active || !row.value)
      throw new OperationError('notFound', '保存搜索不存在或已删除。');
    return row.value;
  }
  result(input: Inputs['library.searchResult']): Outputs['library.searchResult'] {
    this.check('library.searchResult', input);
    const outcome = new RecordReceipts(this.db).search(input.requestId);
    return {
      libraryId: input.libraryId,
      outcome:
        outcome?.libraryId === input.libraryId
          ? outcome
          : { requestId: input.requestId, state: 'notFound' },
    };
  }
  save(input: Save, actor: Actor): SearchReceipt {
    return this.change('save', input, actor);
  }
  delete(input: Delete, actor: Actor): SearchReceipt {
    return this.change('delete', input, actor);
  }
  private change(
    operation: 'save' | 'delete',
    original: Save | Delete,
    principal: Actor,
  ): SearchReceipt {
    const input = structuredClone(original),
      actor = { ...principal };
    this.check(
      operation === 'save' ? 'library.saveSearch' : 'library.deleteSavedSearch',
      input,
      true,
    );
    const kind = operation === 'save' ? 'search-save' : 'search-delete';
    const receipts = new RecordReceipts(this.db);
    const previous = receipts.get(kind, input.requestId, { ...input, actor });
    if (previous) {
      if (previous.libraryId !== input.libraryId)
        throw new OperationError('instanceMismatch', '请求属于原库。');
      return previous;
    }
    const receipt = this.db.transaction(() => {
      let result: SearchReceipt;
      try {
        this.store.access(input.libraryId, true);
        const row = this.db
          .select()
          .from(tables.savedSearches)
          .where(eq(tables.savedSearches.id, input.searchId))
          .get();
        if (
          input.expectedRevision === 0
            ? !!row
            : !row?.active || row.revision !== input.expectedRevision
        )
          throw new OperationError('contentChanged', '保存搜索已变化，请重新读取。');
        const revision = (row?.revision ?? 0) + 1;
        if (!Number.isSafeInteger(revision))
          throw new OperationError('resourceLimit', '修订达到上限。');
        const stamp = new Date().toISOString();
        let value: SavedSearch | null = null;
        if ('definition' in input) {
          if (!input.name.trim())
            throw new OperationError('invalidRequest', '搜索名称不能为空白。');
          this.store.query().checkCollections(input.definition);
          value = {
            id: input.searchId,
            revision,
            name: input.name.trim(),
            definition: input.definition,
            createdAt: row?.value?.createdAt ?? stamp,
            createdBy: row?.value?.createdBy ?? actor,
            updatedAt: stamp,
            updatedBy: actor,
          };
        }
        this.store.access(input.libraryId, true);
        this.db
          .insert(tables.savedSearches)
          .values({ id: input.searchId, revision, active: operation === 'save', value })
          .onConflictDoUpdate({
            target: tables.savedSearches.id,
            set: { revision, active: operation === 'save', value },
          })
          .run();
        this.store.advance();
        result = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          searchId: input.searchId,
          operation,
          state: 'committed',
          revision,
        };
      } catch (error) {
        if (!(error instanceof OperationError)) throw error;
        result = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          searchId: input.searchId,
          operation,
          state: 'rejected',
          error: failure(error),
        };
      }
      receipts.save(kind, { ...input, actor }, result);
      return result;
    });
    if (receipt.state === 'committed') this.store.notify();
    return receipt;
  }
}
