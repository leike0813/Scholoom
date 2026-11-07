import { randomUUID } from 'node:crypto';
import { failure } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type CollectionEditReceipt,
  collectionLimits,
  type LibraryCollection,
  type LibraryInputs,
  type LibraryOutputs,
  validateLibrary,
} from '@scholoom/protocol/library';
import { and, eq, sql } from 'drizzle-orm';
import { activeCollection, readCollection } from './collection-state.js';
import { type LibraryStore, RecordReceipts } from './record-receipts.js';
import * as tables from './schema.js';

type Actor = CallContext['principal'];
type Store = {
  database(): LibraryStore;
  access(libraryId?: string, write?: boolean): void;
  revision(): number;
  advance(): void;
  receiptSaved(): void;
  dirty(): void;
  notify(): void;
};

/** Collection structure changes never rewrite source membership or material records. */
export class CollectionEditor {
  constructor(private readonly store: Store) {}
  private get db() {
    return this.store.database();
  }
  private check(
    method:
      | 'library.collection'
      | 'library.collections'
      | 'library.saveCollection'
      | 'library.editCollection'
      | 'library.collectionEditResult',
    input: unknown,
    write = false,
  ) {
    if (!validateLibrary(method, 'params', input))
      throw new OperationError('invalidRequest', '集合请求无效。');
    this.store.access((input as { libraryId?: string }).libraryId, write);
  }
  private get(id: string): LibraryCollection {
    return readCollection(this.db, id);
  }
  private parent(id: string, parentId?: string) {
    const visited = new Set([id]);
    let current = parentId;
    let ancestors = 0;
    while (current) {
      if (visited.has(current)) throw new OperationError('invalidRequest', '集合不能形成循环。');
      if (++ancestors > collectionLimits.ancestors)
        throw new OperationError('resourceLimit', '集合层级超过本次核查预算。');
      visited.add(current);
      current = this.get(current).parentId;
    }
  }
  collection(input: LibraryInputs['library.collection']) {
    this.check('library.collection', input);
    return this.get(input.collectionId);
  }
  list(input: LibraryInputs['library.collections']): LibraryOutputs['library.collections'] {
    this.check('library.collections', input);
    if (input.parentId) this.get(input.parentId);
    const revision = this.store.revision();
    if (input.observedLibraryRevision !== undefined && input.observedLibraryRevision !== revision)
      throw new OperationError('contentChanged', '集合分页依据已变化，请重新查询。');
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.collections)
      .where(
        and(
          activeCollection(sql`${tables.collections.id}`),
          input.parentId === undefined
            ? undefined
            : sql`json_extract(${tables.collections.value}, '$.parentId') IS ${input.parentId}`,
        ),
      )
      .orderBy(tables.collections.id)
      .offset(offset)
      .limit(limit + 1)
      .all();
    return {
      collections: rows.slice(0, limit).map((row) => row.value),
      libraryRevision: revision,
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  create(input: LibraryInputs['library.saveCollection']) {
    this.check('library.saveCollection', input, true);
    const value = this.db.transaction(() => {
      this.store.access(undefined, true);
      const collection = {
        id: randomUUID(),
        name: input.name.trim(),
        revision: 1,
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
      };
      this.parent(collection.id, collection.parentId);
      this.db.insert(tables.collections).values({ id: collection.id, value: collection }).run();
      this.store.advance();
      return collection;
    });
    this.store.dirty();
    this.store.notify();
    return value;
  }
  result(
    input: LibraryInputs['library.collectionEditResult'],
  ): LibraryOutputs['library.collectionEditResult'] {
    this.check('library.collectionEditResult', input);
    const receipt = new RecordReceipts(this.db).get('collection-edit', input.requestId);
    if (receipt && receipt.libraryId !== input.libraryId)
      throw new OperationError('instanceMismatch', '请求属于备份来源库。');
    return {
      libraryId: input.libraryId,
      outcome: receipt ?? { requestId: input.requestId, state: 'notFound' },
    };
  }
  edit(input: LibraryInputs['library.editCollection'], actor: Actor): CollectionEditReceipt {
    this.check('library.editCollection', input, true);
    const receipts = new RecordReceipts(this.db);
    const prior = receipts.get('collection-edit', input.requestId);
    if (prior) {
      if (prior.libraryId !== input.libraryId)
        throw new OperationError('instanceMismatch', '请求属于备份来源库。');
      receipts.get('collection-edit', input.requestId, { ...input, actor });
      return prior;
    }
    const receipt = this.db.transaction<CollectionEditReceipt>(() => {
      this.store.access(input.libraryId, true);
      let before: LibraryCollection, after: LibraryCollection;
      try {
        before = this.get(input.collectionId);
        if (before.revision !== input.expectedRevision)
          throw new OperationError('contentChanged', '集合已变化，请重新读取。');
        after = { ...before, name: input.changes.name?.trim() ?? before.name };
        if (input.changes.parentId === null) delete after.parentId;
        else if (input.changes.parentId !== undefined) after.parentId = input.changes.parentId;
        this.parent(after.id, after.parentId);
        if (
          (after.name !== before.name || after.parentId !== before.parentId) &&
          !Number.isSafeInteger(before.revision + 1)
        )
          throw new OperationError('resourceLimit', '集合修订达到上限。');
      } catch (error) {
        if (!(error instanceof OperationError)) throw error;
        const rejected = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          collectionId: input.collectionId,
          state: 'rejected' as const,
          error: failure(error),
        };
        receipts.save('collection-edit', { ...input, actor }, rejected);
        this.store.receiptSaved();
        return rejected;
      }
      const changed = after.name !== before.name || after.parentId !== before.parentId;
      if (changed) {
        after.revision++;
        this.db
          .update(tables.collections)
          .set({ value: after })
          .where(eq(tables.collections.id, input.collectionId))
          .run();
        this.store.advance();
      }
      const committed: CollectionEditReceipt = {
        libraryId: input.libraryId,
        requestId: input.requestId,
        collectionId: input.collectionId,
        state: 'committed',
        status: changed ? 'applied' : 'unchanged',
        revision: after.revision,
        before,
        after,
        actor,
        createdAt: new Date().toISOString(),
      };
      receipts.save('collection-edit', { ...input, actor }, committed);
      this.store.receiptSaved();
      return committed;
    });
    this.store.dirty();
    if (receipt.state === 'committed' && receipt.status === 'applied') this.store.notify();
    return receipt;
  }
}
