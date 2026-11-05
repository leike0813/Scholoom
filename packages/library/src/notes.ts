import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { atomicPrivateFile, privateDirectory } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type LibraryInputs,
  type LibraryNote,
  type LibraryOutputs,
  type ReadingRecord,
  validateLibrary,
} from '@scholoom/protocol/library';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { contentBytes, contentDirectory, discardContent } from './content-files.js';
import { type LibraryStore, requestFingerprint } from './record-receipts.js';
import * as tables from './schema.js';

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
type Actor = CallContext['principal'];
type Scope = LibraryInputs['library.note'];
type Version = typeof tables.noteVersions.$inferSelect;
type Store = {
  directory: string;
  database(): LibraryStore;
  access(libraryId: string, write?: boolean): void;
  active(kind: 'source' | 'note', id: string): void;
  source(id: string): void;
  reading(id: string): ReadingRecord;
  changed(): void;
};

/** The library owns publication, provenance and conditional writes of open Markdown. */
export class LibraryNotes {
  readonly directory: string;
  private readonly pending = new Map<string, Set<Promise<unknown>>>();
  constructor(private readonly store: Store) {
    this.directory = join(store.directory, 'notes');
  }
  private get db() {
    return this.store.database();
  }
  initialize() {
    return privateDirectory(this.directory);
  }
  async close() {
    await Promise.allSettled([...this.pending.values()].flatMap((runs) => [...runs]));
  }
  private track<T>(id: string, run: Promise<T>): Promise<T> {
    const runs = this.pending.get(id) ?? new Set<Promise<unknown>>();
    this.pending.set(id, runs);
    runs.add(run);
    void run
      .finally(() => {
        runs.delete(run);
        if (!runs.size) this.pending.delete(id);
      })
      .catch(() => {});
    return run;
  }
  private validate(
    method: 'library.note' | 'library.notes' | 'library.createNote' | 'library.saveNote',
    input: { libraryId: string },
    write = false,
  ) {
    this.store.access(input.libraryId, write);
    if (!validateLibrary(method, 'params', input))
      throw new OperationError('invalidRequest', '笔记请求不符合契约。');
  }
  private row(input: Scope) {
    this.store.access(input.libraryId);
    this.store.active('note', input.noteId);
    const row = this.db.select().from(tables.notes).where(eq(tables.notes.id, input.noteId)).get();
    if (!row) throw new OperationError('notFound', '库笔记不存在。');
    if (row.sourceId) this.store.source(row.sourceId);
    return row;
  }
  list(input: LibraryInputs['library.notes']): LibraryOutputs['library.notes'] {
    this.validate('library.notes', input);
    if (input.sourceId) this.store.source(input.sourceId);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.notes)
      .where(
        and(
          eq(tables.notes.active, true),
          input.sourceId === null
            ? isNull(tables.notes.sourceId)
            : input.sourceId
              ? eq(tables.notes.sourceId, input.sourceId)
              : undefined,
          sql`(${tables.notes.sourceId} IS NULL OR EXISTS (SELECT 1 FROM sources WHERE sources.id = ${tables.notes.sourceId} AND sources.active = 1))`,
        ),
      )
      .orderBy(asc(tables.notes.id))
      .limit(limit + 1)
      .offset(offset)
      .all();
    const notes: LibraryNote[] = [];
    let bytes = 0;
    for (const row of rows.slice(0, limit)) {
      const size = Buffer.byteLength(JSON.stringify(row.value));
      if (notes.length && bytes + size > 524288) break;
      notes.push(row.value);
      bytes += size;
    }
    return { notes, ...(rows.length > notes.length ? { nextOffset: offset + notes.length } : {}) };
  }
  static bytes(directory: string, version: Version): Promise<Buffer> {
    return contentBytes(directory, { ...version, ownerId: version.noteId }, 262144);
  }
  async read(input: Scope): Promise<LibraryOutputs['library.note']> {
    input = { libraryId: input.libraryId, noteId: input.noteId };
    this.validate('library.note', input);
    const row = this.row(input);
    const version = this.db
      .select()
      .from(tables.noteVersions)
      .where(eq(tables.noteVersions.file, row.file))
      .get();
    if (!version) throw new OperationError('unavailable', '笔记正文修订登记缺失。');
    let content: string;
    try {
      content = new TextDecoder('utf8', { fatal: true }).decode(
        await LibraryNotes.bytes(this.directory, version),
      );
    } catch (error) {
      if (error instanceof OperationError) throw error;
      throw new OperationError('unavailable', '笔记正文缺失、编码无效或读取失败；请核查库文件。');
    }
    const after = this.row(input);
    if (after.value.revision !== row.value.revision || after.file !== row.file)
      throw new OperationError('contentChanged', '笔记已变化，请重读。');
    return { note: row.value, content, basis: `${row.value.revision}:${row.file}` };
  }
  private async candidate(noteId: string, content: string): Promise<Version> {
    if (Buffer.byteLength(content) > 262144 || content.includes('\0'))
      throw new OperationError('tooLarge', '笔记正文超过容量或不是有效文本。');
    const file = `${randomUUID()}.md`;
    const directory = join(this.directory, noteId);
    const pinned = await contentDirectory(this.directory, noteId, true);
    if (!pinned) throw new OperationError('unavailable', '笔记目录缺失。');
    await atomicPrivateFile(directory, file, content, pinned.identity);
    await pinned.verify();
    return { file, noteId, digest: digest(Buffer.from(content)) };
  }
  create(
    input: LibraryInputs['library.createNote'],
    actor: Actor,
    signal?: AbortSignal,
    authorize: () => void = () => {},
  ): Promise<LibraryOutputs['library.note']> {
    return this.track(input.noteId, this.createInner(input, actor, signal, authorize));
  }
  private async createInner(
    input: LibraryInputs['library.createNote'],
    actor: Actor,
    signal?: AbortSignal,
    authorize: () => void = () => {},
  ) {
    this.validate('library.createNote', input, true);
    authorize();
    signal?.throwIfAborted();
    this.store.active('note', input.noteId);
    const creation = requestFingerprint({ input, actor });
    const previous = this.db
      .select()
      .from(tables.notes)
      .where(eq(tables.notes.id, input.noteId))
      .get();
    if (previous) {
      if (previous.creation !== creation)
        throw new OperationError('contentChanged', '笔记身份已有不同创建输入。');
      const result = await this.read(input);
      authorize();
      return result;
    }
    if ((input.recordId === undefined) !== (input.recordRevision === undefined))
      throw new OperationError('invalidRequest', '来源批注必须包含观测修订。');
    const origin = input.recordId ? this.store.reading(input.recordId) : undefined;
    if (origin && (origin.deleted || origin.revision !== input.recordRevision))
      throw new OperationError('contentChanged', '来源批注已经变化。');
    if (origin && input.sourceId && input.sourceId !== origin.sourceId)
      throw new OperationError('invalidRequest', '来源批注不属于所选题录。');
    const sourceId = input.sourceId ?? origin?.sourceId;
    if (sourceId) this.store.source(sourceId);
    const content = origin
      ? [
          origin.quote
            ? origin.quote
                .split('\n')
                .map((line) => `> ${line}`)
                .join('\n')
            : '',
          origin.body,
        ]
          .filter(Boolean)
          .join('\n\n')
      : input.content;
    const version = await this.candidate(input.noteId, content);
    signal?.throwIfAborted();
    this.db.transaction(() => {
      authorize();
      this.store.access(input.libraryId, true);
      this.store.active('note', input.noteId);
      if (sourceId) this.store.source(sourceId);
      if (origin && this.store.reading(origin.id).revision !== origin.revision)
        throw new OperationError('contentChanged', '来源批注已变化。');
      const existing = this.db
        .select()
        .from(tables.notes)
        .where(eq(tables.notes.id, input.noteId))
        .get();
      if (existing) {
        if (existing.creation !== creation)
          throw new OperationError('contentChanged', '笔记身份已有不同创建输入。');
        return;
      }
      const now = new Date().toISOString();
      const value: LibraryNote = {
        id: input.noteId,
        title: input.title,
        revision: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: actor,
        updatedBy: actor,
        ...(sourceId ? { sourceId } : {}),
        ...(origin ? { origin } : {}),
      };
      this.db
        .insert(tables.noteVersions)
        .values({ ...version, noteId: input.noteId })
        .run();
      this.db
        .insert(tables.notes)
        .values({
          id: input.noteId,
          sourceId: sourceId ?? null,
          value,
          file: version.file,
          creation,
        })
        .run();
    });
    this.store.changed();
    const result = await this.read(input);
    authorize();
    return result;
  }
  save(
    input: LibraryInputs['library.saveNote'],
    actor: Actor,
    signal?: AbortSignal,
    authorize: () => void = () => {},
  ): Promise<LibraryOutputs['library.note']> {
    return this.track(input.noteId, this.saveInner(input, actor, signal, authorize));
  }
  private async saveInner(
    input: LibraryInputs['library.saveNote'],
    actor: Actor,
    signal?: AbortSignal,
    authorize: () => void = () => {},
  ) {
    this.validate('library.saveNote', input, true);
    authorize();
    const before = await this.read(input);
    if (before.note.revision !== input.expectedRevision || before.basis !== input.basis)
      throw new OperationError('contentChanged', '笔记修订已变化。');
    const version = await this.candidate(input.noteId, input.content);
    signal?.throwIfAborted();
    const checked = await this.read(input);
    signal?.throwIfAborted();
    this.db.transaction(() => {
      authorize();
      this.store.access(input.libraryId, true);
      const row = this.row(input);
      if (
        checked.basis !== input.basis ||
        row.value.revision !== input.expectedRevision ||
        `${row.value.revision}:${row.file}` !== input.basis
      )
        throw new OperationError('contentChanged', '笔记修订已变化。');
      const revision = row.value.revision + 1;
      if (!Number.isSafeInteger(revision))
        throw new OperationError('resourceLimit', '笔记修订达到上限。');
      const value = {
        ...row.value,
        title: input.title ?? row.value.title,
        revision,
        updatedBy: actor,
        updatedAt: new Date().toISOString(),
      };
      this.db
        .insert(tables.noteVersions)
        .values({ ...version, noteId: input.noteId })
        .run();
      this.db
        .update(tables.notes)
        .set({ value, file: version.file })
        .where(eq(tables.notes.id, input.noteId))
        .run();
    });
    this.store.changed();
    const result = await this.read(input);
    authorize();
    return result;
  }
  async discard(noteId: string, check: () => void): Promise<void> {
    await Promise.allSettled(this.pending.get(noteId) ?? []);
    await discardContent(
      this.directory,
      noteId,
      check,
      () =>
        this.db
          .select()
          .from(tables.noteVersions)
          .where(eq(tables.noteVersions.noteId, noteId))
          .limit(100)
          .all()
          .map((v) => v.file),
      (file) => {
        this.db.delete(tables.noteVersions).where(eq(tables.noteVersions.file, file)).run();
      },
    );
    check();
    this.db.delete(tables.noteVersions).where(eq(tables.noteVersions.noteId, noteId)).run();
  }
}
