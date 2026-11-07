import { OperationError } from '@scholoom/protocol/core';
import { eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { LibraryStore } from './record-receipts.js';
import * as tables from './schema.js';

export const activeCollection = (id: SQL) =>
  sql`NOT EXISTS (SELECT 1 FROM trash_objects WHERE key = 'collection:' || ${id} AND state != 'active')`;

export function readCollection(db: LibraryStore, id: string) {
  const deletion = db
    .select()
    .from(tables.trashObjects)
    .where(eq(tables.trashObjects.key, `collection:${id}`))
    .get();
  if (deletion && deletion.state !== 'active')
    throw new OperationError('objectDeleted', '集合已删除，请核查回收站及删除历史。');
  const row = db.select().from(tables.collections).where(eq(tables.collections.id, id)).get();
  if (!row) throw new OperationError('notFound', '集合不存在。');
  return row.value;
}

export function visibleCollectionIds(db: LibraryStore, ids: string[]): string[] {
  if (!ids.length) return [];
  const rows = db
    .select({
      id: tables.collections.id,
      active: activeCollection(sql`${tables.collections.id}`).mapWith(Boolean),
    })
    .from(tables.collections)
    .where(inArray(tables.collections.id, ids))
    .all();
  const existing = new Set(rows.map((row) => row.id));
  if (ids.some((id) => !existing.has(id)))
    throw new OperationError('notFound', '成员引用的集合不存在，请核查库记录。');
  const active = new Set(rows.filter((row) => row.active).map((row) => row.id));
  return ids.filter((id) => active.has(id));
}

/** Ordinary edits act on visible membership while preserving recoverable collection links. */
export function mergeCollectionIds(
  db: LibraryStore,
  before: string[],
  requested: string[],
): string[] {
  for (const id of requested) readCollection(db, id);
  const visible = new Set(visibleCollectionIds(db, before));
  const hidden = before.filter((id) => !visible.has(id));
  return [...new Set([...requested, ...hidden])];
}
