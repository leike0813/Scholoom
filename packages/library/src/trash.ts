import { setImmediate } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { failure } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type TrashInputs,
  type TrashOutputs,
  type TrashReceipt,
  type TrashRecord,
  type TrashTarget,
  validateTrash,
} from '@scholoom/protocol/library';
import { and, asc, desc, eq, gt, ne, sql } from 'drizzle-orm';
import type { LibraryAnalyses } from './analysis.js';
import type { MaterialFiles } from './material-files.js';
import type { LibraryNotes } from './notes.js';
import { type LibraryStore, requestFingerprint } from './record-receipts.js';
import * as tables from './schema.js';

const keyOf = (target: TrashTarget) => `${target.kind}:${target.id}`;
type Store = {
  database(): LibraryStore;
  access(libraryId: string, write?: boolean): void;
  changed(): void;
  materials: MaterialFiles;
  notes(): LibraryNotes;
  analyses(): LibraryAnalyses;
  discardIndex(kind: 'source' | 'attachment' | 'note' | 'analysis', id: string): void;
};

/** Object lifecycle and deletion evidence share the library transaction and authority. */
export class LibraryTrash {
  private readonly pending = new Map<string, Promise<TrashReceipt>>();
  constructor(private readonly store: Store) {}
  private get db() {
    return this.store.database();
  }
  async close(): Promise<void> {
    await Promise.allSettled(this.pending.values());
  }
  record(target: TrashTarget): TrashRecord | undefined {
    return this.db
      .select()
      .from(tables.trashObjects)
      .where(eq(tables.trashObjects.key, keyOf(target)))
      .get()?.value;
  }
  assertActive(target: TrashTarget): void {
    const record = this.record(target);
    if (record && record.state !== 'active')
      throw new OperationError(
        'objectDeleted',
        `已删除：${record.title}。请查询删除历史后决定恢复或调整引用。`,
      );
  }
  analysisRevision(id: string, contentRevision: number): number {
    const record = this.record({ kind: 'analysis', id });
    const revision =
      record?.state === 'trashed' ? record.revision : contentRevision + (record?.revision ?? 0);
    if (!Number.isSafeInteger(revision))
      throw new OperationError('resourceLimit', '分析回收修订达到上限。');
    return revision;
  }
  private input(method: keyof TrashInputs, input: { libraryId: string }, write = false): void {
    this.store.access(input.libraryId, write);
    if (!validateTrash(method, 'params', input))
      throw new OperationError('invalidRequest', '回收请求不符合契约。');
  }
  private receipt(requestId: string, input?: unknown): TrashReceipt | undefined {
    const row = this.db
      .select()
      .from(tables.trashRequests)
      .where(eq(tables.trashRequests.requestId, requestId))
      .get();
    if (row && input && row.value.libraryId !== (input as { libraryId: string }).libraryId)
      throw new OperationError('instanceMismatch', '原操作属于备份来源库。');
    if (row && input !== undefined && !isDeepStrictEqual(JSON.parse(row.request), input))
      throw new OperationError('invalidRequest', '请求身份已经用于其他内容。');
    return row?.value;
  }
  result(input: TrashInputs['library.trashResult']): TrashOutputs['library.trashResult'] {
    this.input('library.trashResult', input);
    const saved = this.db
      .select()
      .from(tables.trashRequests)
      .where(eq(tables.trashRequests.requestId, input.requestId))
      .get();
    return {
      libraryId: input.libraryId,
      ...(saved
        ? { request: JSON.parse(saved.request) as TrashInputs['library.changeTrash'] }
        : {}),
      outcome: this.receipt(input.requestId) ?? { state: 'notFound', requestId: input.requestId },
    };
  }
  list(input: TrashInputs['library.trash']): TrashOutputs['library.trash'] {
    this.input('library.trash', input);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.trashObjects)
      .where(ne(tables.trashObjects.state, 'active'))
      .orderBy(tables.trashObjects.key)
      .limit(limit + 1)
      .offset(offset)
      .all();
    return {
      records: rows.slice(0, limit).map((r) => r.value),
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  history(input: TrashInputs['library.trashHistory']): TrashOutputs['library.trashHistory'] {
    this.input('library.trashHistory', input);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.trashHistory)
      .where(eq(tables.trashHistory.key, keyOf(input.target)))
      .orderBy(desc(tables.trashHistory.seq))
      .limit(limit + 1)
      .offset(offset)
      .all();
    return {
      records: rows.slice(0, limit).map((r) => r.value),
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  change(
    input: TrashInputs['library.changeTrash'],
    actor: CallContext['principal'],
    signal?: AbortSignal,
  ): Promise<TrashReceipt> {
    this.input('library.changeTrash', input, true);
    signal?.throwIfAborted();
    const previous = this.receipt(input.requestId, input);
    if (previous && previous.libraryId !== input.libraryId)
      throw new OperationError('instanceMismatch', '原操作属于备份来源库。');
    if (previous && previous.state !== 'pending') return Promise.resolve(previous);
    const running = this.pending.get(input.requestId);
    if (running) return running;
    const run = this.apply(input, actor, signal);
    this.pending.set(input.requestId, run);
    void run.finally(() => this.pending.delete(input.requestId)).catch(() => {});
    return run;
  }
  private save(input: TrashInputs['library.changeTrash'], value: TrashReceipt): void {
    this.db
      .insert(tables.trashRequests)
      .values({ requestId: input.requestId, request: JSON.stringify(input), value })
      .onConflictDoUpdate({ target: tables.trashRequests.requestId, set: { value } })
      .run();
  }
  private remember(record: TrashRecord): void {
    const key = keyOf(record.target);
    this.db
      .insert(tables.trashObjects)
      .values({ key, state: record.state, value: record })
      .onConflictDoUpdate({
        target: tables.trashObjects.key,
        set: { state: record.state, value: record },
      })
      .run();
    this.db.insert(tables.trashHistory).values({ key, value: record }).run();
  }
  private clearAttachment(id: string): void {
    this.db
      .delete(tables.readingHistory)
      .where(
        sql`${tables.readingHistory.recordId} IN (SELECT id FROM reading_records WHERE attachmentId = ${id})`,
      )
      .run();
    this.db.delete(tables.readingRecords).where(eq(tables.readingRecords.attachmentId, id)).run();
    this.db.delete(tables.attachments).where(eq(tables.attachments.id, id)).run();
  }
  private async cleanupYield(
    input: TrashInputs['library.changeTrash'],
    signal?: AbortSignal,
  ): Promise<void> {
    await setImmediate();
    signal?.throwIfAborted();
    this.store.access(input.libraryId, true);
  }
  private async redactAttachment(
    id: string,
    input: TrashInputs['library.changeTrash'],
    signal?: AbortSignal,
  ): Promise<void> {
    let after = '';
    for (;;) {
      const rows = this.db
        .select()
        .from(tables.recordOperations)
        .where(
          and(
            eq(tables.recordOperations.kind, 'attachment-edit'),
            gt(tables.recordOperations.requestId, after),
            sql`json_extract(${tables.recordOperations.request}, '$.attachmentId') = ${id}`,
          ),
        )
        .orderBy(asc(tables.recordOperations.requestId))
        .limit(100)
        .all();
      if (!rows.length) break;
      this.db.transaction(() => {
        for (const row of rows) {
          after = row.requestId;
          this.db
            .update(tables.recordOperations)
            .set({
              request: JSON.stringify({ attachmentId: id, purged: true }),
              requestHash: row.requestHash ?? requestFingerprint(JSON.parse(row.request)),
            })
            .where(eq(tables.recordOperations.requestId, row.requestId))
            .run();
        }
      });
      await this.cleanupYield(input, signal);
    }
  }
  private async redactBatches(
    target: TrashTarget,
    input: TrashInputs['library.changeTrash'],
    signal?: AbortSignal,
  ): Promise<void> {
    const field = target.kind === 'source' ? 'sourceId' : 'attachmentId';
    let after = 0;
    for (;;) {
      const entries = this.db
        .select()
        .from(tables.entries)
        .where(
          and(
            gt(tables.entries.seq, after),
            sql`json_extract(${tables.entries.value}, ${'$.'.concat(field)}) = ${target.id}`,
          ),
        )
        .orderBy(asc(tables.entries.seq))
        .limit(100)
        .all();
      if (!entries.length) break;
      this.db.transaction(() => {
        for (const entry of entries) {
          after = entry.seq;
          const batch = this.db
            .select()
            .from(tables.batches)
            .where(eq(tables.batches.id, entry.batchId))
            .get();
          if (!batch) continue;
          const request = structuredClone(batch.request);
          if (request.kind === 'metadata') {
            const parsed = JSON.parse(request.input.json);
            const rows = Array.isArray(parsed) ? parsed : [parsed];
            rows[entry.position] = { title: '已永久删除' };
            request.input.json = JSON.stringify(Array.isArray(parsed) ? rows : rows[0]);
          } else if ('paths' in request.input) request.input.paths[entry.position] = '已永久删除';
          else request.input.projectPaths[entry.position] = '已永久删除';
          this.db
            .update(tables.batches)
            .set({ request, requestHash: batch.requestHash ?? requestFingerprint(batch.request) })
            .where(eq(tables.batches.id, batch.id))
            .run();
          this.db
            .update(tables.entries)
            .set({ input: null, value: { ...entry.value, conflicts: [] } })
            .where(eq(tables.entries.seq, entry.seq))
            .run();
        }
      });
      await this.cleanupYield(input, signal);
    }
  }
  private async redactSource(
    id: string,
    input: TrashInputs['library.changeTrash'],
    signal?: AbortSignal,
  ): Promise<void> {
    let after = '';
    for (;;) {
      const operations = this.db
        .select()
        .from(tables.recordOperations)
        .where(
          and(
            gt(tables.recordOperations.requestId, after),
            sql`EXISTS (SELECT 1 FROM json_each(CASE json_type(${tables.recordOperations.request}, '$.changes') WHEN 'array' THEN json_extract(${tables.recordOperations.request}, '$.changes') ELSE '[]' END) WHERE json_extract(value, '$.sourceId') = ${id})`,
          ),
        )
        .orderBy(asc(tables.recordOperations.requestId))
        .limit(100)
        .all();
      if (!operations.length) break;
      this.db.transaction(() => {
        for (const operation of operations) {
          after = operation.requestId;
          const request = JSON.parse(operation.request);
          request.changes = request.changes.map((change: { sourceId: string }) =>
            change.sourceId === id ? { sourceId: id, purged: true } : change,
          );
          this.db
            .update(tables.recordOperations)
            .set({
              request: JSON.stringify(request),
              requestHash:
                operation.requestHash ?? requestFingerprint(JSON.parse(operation.request)),
            })
            .where(eq(tables.recordOperations.requestId, operation.requestId))
            .run();
        }
      });
      await this.cleanupYield(input, signal);
    }
    after = '';
    for (;;) {
      const edits = this.db
        .select()
        .from(tables.organizationEdits)
        .where(
          and(
            gt(tables.organizationEdits.requestId, after),
            sql`EXISTS (SELECT 1 FROM json_each(json_extract(${tables.organizationEdits.value}, '$.participants')) WHERE json_extract(value, '$.sourceId') = ${id})`,
          ),
        )
        .orderBy(asc(tables.organizationEdits.requestId))
        .limit(100)
        .all();
      if (!edits.length) break;
      this.db.transaction(() => {
        for (const edit of edits) {
          after = edit.requestId;
          const value = {
            ...edit.value,
            participants: edit.value.participants.map((p) =>
              p.sourceId === id ? { ...p, before: {}, after: {} } : p,
            ),
          };
          this.db
            .update(tables.organizationEdits)
            .set({ value })
            .where(eq(tables.organizationEdits.requestId, edit.requestId))
            .run();
        }
      });
      await this.cleanupYield(input, signal);
    }
  }
  private clearSource(id: string): void {
    this.db.delete(tables.history).where(eq(tables.history.sourceId, id)).run();
    this.db.delete(tables.originalRecords).where(eq(tables.originalRecords.sourceId, id)).run();
    this.db.delete(tables.recordHistory).where(eq(tables.recordHistory.sourceId, id)).run();
    this.db.delete(tables.citationKeys).where(eq(tables.citationKeys.sourceId, id)).run();
    this.db.delete(tables.sources).where(eq(tables.sources.id, id)).run();
  }
  private async apply(
    input: TrashInputs['library.changeTrash'],
    actor: CallContext['principal'],
    signal?: AbortSignal,
  ): Promise<TrashReceipt> {
    let receipt = this.db.transaction<TrashReceipt>(() => {
      this.store.access(input.libraryId, true);
      const previous = this.receipt(input.requestId, input);
      if (previous) return previous;
      try {
        const { target, action } = input;
        const current = this.record(target);
        if (current?.state === 'purging' && action === 'purge') {
          if (current.revision !== input.expectedRevision)
            throw new OperationError('contentChanged', '清理状态已变化，请重新核查。');
          const original = this.receipt(current.requestId);
          if (original?.libraryId === input.libraryId)
            throw new OperationError('invalidRequest', '请按原请求核查并继续清理。');
          const record: TrashRecord = {
            ...current,
            actor,
            requestId: input.requestId,
            occurredAt: new Date().toISOString(),
          };
          const result: TrashReceipt = {
            libraryId: input.libraryId,
            requestId: input.requestId,
            state: 'pending',
            record,
          };
          this.remember(record);
          this.save(input, result);
          return result;
        }
        if (current?.state === 'purging' || current?.state === 'purged')
          throw new OperationError('objectDeleted', '对象正在或已经永久删除。');
        const source =
          target.kind === 'source'
            ? this.db.select().from(tables.sources).where(eq(tables.sources.id, target.id)).get()
            : undefined;
        const attachment =
          target.kind === 'attachment'
            ? this.db
                .select()
                .from(tables.attachments)
                .where(eq(tables.attachments.id, target.id))
                .get()
            : undefined;
        const note =
          target.kind === 'note'
            ? this.db.select().from(tables.notes).where(eq(tables.notes.id, target.id)).get()
            : undefined;
        const analysis =
          target.kind === 'analysis'
            ? this.db.select().from(tables.analyses).where(eq(tables.analyses.id, target.id)).get()
            : undefined;
        if (!source && !attachment && !note && !analysis)
          throw new OperationError('notFound', '目标不存在且无可恢复对象。');
        if (attachment) this.assertActive({ kind: 'source', id: attachment.sourceId });
        if (note?.sourceId) this.assertActive({ kind: 'source', id: note.sourceId });
        if (analysis) this.assertActive({ kind: 'source', id: analysis.sourceId });
        const revision = analysis
          ? this.analysisRevision(analysis.id, analysis.value?.revision ?? 0)
          : (source?.value.revision ?? note?.value.revision ?? current?.revision ?? 0);
        if (revision !== input.expectedRevision)
          throw new OperationError('contentChanged', '对象已变化，请重读后操作。');
        if (action === 'trash' ? current?.state === 'trashed' : current?.state !== 'trashed')
          throw new OperationError('invalidRequest', '目标当前状态不允许此操作。');
        const active = action === 'restore';
        if (
          active &&
          source?.doi &&
          source.version !== 'unspecified' &&
          this.db
            .select()
            .from(tables.sources)
            .where(
              and(
                eq(tables.sources.doi, source.doi),
                eq(tables.sources.version, source.version),
                eq(tables.sources.active, true),
              ),
            )
            .get()
        )
          throw new OperationError('targetAmbiguous', '活动库已有相同 DOI 与版本，不能覆盖恢复。');
        if (
          active &&
          attachment &&
          this.db
            .select()
            .from(tables.attachments)
            .where(
              and(
                eq(tables.attachments.sourceId, attachment.sourceId),
                eq(tables.attachments.purpose, attachment.purpose),
                eq(tables.attachments.storage, attachment.storage),
                eq(tables.attachments.hash, attachment.hash),
                eq(tables.attachments.active, true),
              ),
            )
            .get()
        )
          throw new OperationError('targetAmbiguous', '活动库已有相同附件，不能覆盖恢复。');
        const next = revision + 1;
        if (!Number.isSafeInteger(next))
          throw new OperationError('resourceLimit', '对象修订达到上限。');
        if (analysis && active && !Number.isSafeInteger((analysis.value?.revision ?? 0) + next))
          throw new OperationError('resourceLimit', '分析回收修订达到上限。');
        const record: TrashRecord = {
          target,
          ...(attachment ? { sourceId: attachment.sourceId } : {}),
          ...(note?.sourceId ? { sourceId: note.sourceId } : {}),
          ...(analysis ? { sourceId: analysis.sourceId } : {}),
          title: (
            source?.value.metadata.title ??
            note?.value.title ??
            (analysis ? '分析成果' : undefined) ??
            attachment?.value.value.name ??
            '文献'
          ).slice(0, 512),
          revision: next,
          state: action === 'purge' ? 'purging' : active ? 'active' : 'trashed',
          actor,
          occurredAt: new Date().toISOString(),
          requestId: input.requestId,
        };
        if (source)
          this.db
            .update(tables.sources)
            .set({
              active,
              value: { ...source.value, revision: next, updatedAt: record.occurredAt },
            })
            .where(eq(tables.sources.id, source.id))
            .run();
        if (attachment)
          this.db
            .update(tables.attachments)
            .set({ active })
            .where(eq(tables.attachments.id, attachment.id))
            .run();
        if (note)
          this.db
            .update(tables.notes)
            .set({ active, value: { ...note.value, revision: next, updatedAt: record.occurredAt } })
            .where(eq(tables.notes.id, note.id))
            .run();
        if (analysis)
          this.db
            .update(tables.analyses)
            .set({ active })
            .where(eq(tables.analyses.id, analysis.id))
            .run();
        this.remember(record);
        const result: TrashReceipt = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          state: action === 'purge' ? 'pending' : 'committed',
          record,
        };
        this.save(input, result);
        return result;
      } catch (error) {
        if (!(error instanceof OperationError)) throw error;
        const result: TrashReceipt = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          state: 'rejected',
          error: failure(error),
        };
        this.save(input, result);
        return result;
      }
    });
    this.store.changed();
    if (receipt.state !== 'pending') return receipt;
    const record = receipt.record;
    try {
      if (record.target.kind === 'analysis' || record.target.kind === 'source') {
        let afterAnalysis = '';
        for (;;) {
          const ids =
            record.target.kind === 'analysis'
              ? afterAnalysis
                ? []
                : [record.target.id]
              : this.store.analyses().owners(record.target.id, afterAnalysis);
          if (!ids.length) break;
          for (const id of ids) {
            await this.store.analyses().discard(id, () => {
              signal?.throwIfAborted();
              this.store.access(input.libraryId, true);
            });
            this.db.transaction(() => {
              if (record.target.kind === 'source') {
                const row = this.db
                  .select()
                  .from(tables.analyses)
                  .where(eq(tables.analyses.id, id))
                  .get();
                this.remember({
                  ...record,
                  target: { kind: 'analysis', id },
                  sourceId: record.target.id,
                  title: '分析成果',
                  revision:
                    Math.max(
                      row?.value?.revision ?? 0,
                      this.record({ kind: 'analysis', id })?.revision ?? 0,
                    ) + 1,
                  state: 'purged',
                });
              }
              this.db.delete(tables.analyses).where(eq(tables.analyses.id, id)).run();
            });
            afterAnalysis = id;
          }
          await this.cleanupYield(input, signal);
        }
      }
      if (record.target.kind === 'note' || record.target.kind === 'source') {
        let afterNote = '';
        for (;;) {
          const rows = this.db
            .select()
            .from(tables.notes)
            .where(
              record.target.kind === 'note'
                ? eq(tables.notes.id, record.target.id)
                : and(eq(tables.notes.sourceId, record.target.id), gt(tables.notes.id, afterNote)),
            )
            .orderBy(tables.notes.id)
            .limit(100)
            .all();
          if (!rows.length) break;
          for (const row of rows) {
            await this.store.notes().discard(row.id, () => {
              signal?.throwIfAborted();
              this.store.access(input.libraryId, true);
            });
            this.db.transaction(() => {
              if (record.target.kind === 'source')
                this.remember({
                  ...record,
                  target: { kind: 'note', id: row.id },
                  ...(row.sourceId ? { sourceId: row.sourceId } : {}),
                  title: row.value.title,
                  revision: row.value.revision + 1,
                  state: 'purged',
                });
              this.db.delete(tables.notes).where(eq(tables.notes.id, row.id)).run();
              this.store.discardIndex('note', row.id);
            });
            afterNote = row.id;
          }
          await this.cleanupYield(input, signal);
        }
      }
      let after = '';
      for (; record.target.kind === 'source' || record.target.kind === 'attachment'; ) {
        const rows = this.db
          .select()
          .from(tables.attachments)
          .where(
            record.target.kind === 'source'
              ? and(
                  eq(tables.attachments.sourceId, record.target.id),
                  gt(tables.attachments.id, after),
                )
              : eq(tables.attachments.id, record.target.id),
          )
          .orderBy(asc(tables.attachments.id))
          .limit(100)
          .all();
        if (!rows.length) break;
        for (const row of rows) {
          signal?.throwIfAborted();
          this.store.access(input.libraryId, true);
          if (row.storage === 'managed') await this.store.materials.discard(row.id);
          signal?.throwIfAborted();
          this.store.access(input.libraryId, true);
          await this.redactBatches({ kind: 'attachment', id: row.id }, input, signal);
          await this.redactAttachment(row.id, input, signal);
          this.db.transaction(() => {
            if (record.target.kind === 'source')
              this.remember({
                ...record,
                target: { kind: 'attachment', id: row.id },
                sourceId: row.sourceId,
                title: row.value.value.name.slice(0, 512),
                revision: (this.record({ kind: 'attachment', id: row.id })?.revision ?? 0) + 1,
                state: 'purged',
              });
            this.clearAttachment(row.id);
            this.store.discardIndex('attachment', row.id);
          });
          after = row.id;
        }
      }
      this.store.access(input.libraryId, true);
      signal?.throwIfAborted();
      if (record.target.kind === 'source' || record.target.kind === 'attachment')
        await this.redactBatches(record.target, input, signal);
      if (record.target.kind === 'source') await this.redactSource(record.target.id, input, signal);
      receipt = this.db.transaction<TrashReceipt>(() => {
        if (record.target.kind === 'source') this.clearSource(record.target.id);
        const final = { ...record, state: 'purged' as const, occurredAt: new Date().toISOString() };
        this.remember(final);
        const result: TrashReceipt = {
          libraryId: input.libraryId,
          requestId: input.requestId,
          state: 'committed',
          record: final,
        };
        this.save(input, result);
        return result;
      });
    } catch (error) {
      receipt = {
        libraryId: input.libraryId,
        requestId: input.requestId,
        state: 'pending',
        record,
        error: failure(error),
      };
      this.save(input, receipt);
    }
    this.store.changed();
    return receipt;
  }
}
