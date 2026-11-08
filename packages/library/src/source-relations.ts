import { OperationError } from '@scholoom/protocol/core';
import { type LibrarySource, strings } from '@scholoom/protocol/library';
import { eq, ne, sql } from 'drizzle-orm';
import type { LibraryStore } from './record-receipts.js';
import * as tables from './schema.js';

type Store = {
  database(): LibraryStore;
  active(id: string): void;
};

/** Both callers run inside the library's existing source transaction. */
export class SourceRelations {
  constructor(private readonly store: Store) {}
  private get db() {
    return this.store.database();
  }
  reconcile(before: LibrarySource, requested: readonly string[]): string[] {
    const ids = [...new Set(requested)];
    if (ids.includes(before.id)) throw new OperationError('invalidRequest', '文献不能关联自身。');
    if (ids.length > strings.maxItems)
      throw new OperationError('resourceLimit', '相关文献超过当前上限。');
    const changes: Array<{ before: LibrarySource; ids: string[] }> = [];
    for (const id of new Set([...before.relatedIds, ...ids])) {
      const existed = before.relatedIds.includes(id);
      const included = ids.includes(id);
      if (!existed && included) this.store.active(id);
      if (existed === included) continue;
      const peer = this.db.select().from(tables.sources).where(eq(tables.sources.id, id)).get();
      if (!peer) continue;
      const next = peer.value.relatedIds.filter((value) => value !== before.id);
      if (included) next.push(before.id);
      if (
        next.length === peer.value.relatedIds.length &&
        included === peer.value.relatedIds.includes(before.id)
      )
        continue;
      this.validate(peer.value, next);
      changes.push({ before: peer.value, ids: next });
    }
    for (const change of changes) this.write(change.before, change.ids);
    return ids;
  }
  erase(id: string): void {
    const peers = this.db
      .select()
      .from(tables.sources)
      .where(
        sql`${ne(tables.sources.id, id)} AND EXISTS (SELECT 1 FROM json_each(${tables.sources.value}, '$.relatedIds') WHERE value = ${id})`,
      )
      .limit(strings.maxItems + 1)
      .all();
    if (peers.length > strings.maxItems)
      throw new OperationError('resourceLimit', '关联清理范围超过当前上限，请核查关系。');
    const changes = peers.map((peer) => ({
      before: peer.value,
      ids: peer.value.relatedIds.filter((value) => value !== id),
    }));
    for (const change of changes) this.validate(change.before, change.ids);
    for (const change of changes) this.write(change.before, change.ids);
  }
  private validate(source: LibrarySource, ids: string[]) {
    if (ids.length > strings.maxItems || !Number.isSafeInteger(source.revision + 1))
      throw new OperationError('resourceLimit', '相关文献容量或修订达到上限。');
  }
  private write(before: LibrarySource, relatedIds: string[]) {
    this.db.insert(tables.history).values({ sourceId: before.id, value: before }).run();
    this.db
      .update(tables.sources)
      .set({
        value: {
          ...before,
          relatedIds,
          revision: before.revision + 1,
          updatedAt: new Date().toISOString(),
        },
      })
      .where(eq(tables.sources.id, before.id))
      .run();
  }
}
