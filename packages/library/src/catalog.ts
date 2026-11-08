import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setImmediate as yieldTask } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { atomicPrivateFile, failure, privateDirectory } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import type { EditorInputs, EditorOutputs } from '@scholoom/protocol/editor';
import type { FulltextInputs } from '@scholoom/protocol/library';
import {
  type CslMetadata,
  type DocumentInputs,
  type DocumentOutputs,
  isCatalogSelectionInput,
  isCslMetadata,
  type LibraryBackup,
  type LibraryBatch,
  type LibraryEntry,
  type LibraryInputs,
  type LibraryModuleInputs,
  type LibraryModuleOutputs,
  type LibraryOutputs,
  type LibrarySearchInputs,
  type LibrarySearchOutputs,
  type LibrarySource,
  type LibraryStatus,
  type OrganizationInputs,
  type OrganizationOutputs,
  type ReadingAuthor,
  type ReadingRecord,
  type RecordReceipt,
  recordLimits,
  validateLibrary,
} from '@scholoom/protocol/library';
import type { ProjectMaterial, ProjectMaterialPort } from '@scholoom/protocol/projects';
import Database from 'better-sqlite3';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { LibraryAnalyses } from './analysis.js';
import { AttachmentEditor } from './attachment-details.js';
import {
  analysisStateExpression,
  attachmentStateExpression,
  CatalogQuery,
} from './catalog-query.js';
import { mergeCollectionIds, readCollection, visibleCollectionIds } from './collection-state.js';
import { CollectionEditor } from './collections.js';
import { contentDirectory } from './content-files.js';
import type { DocumentMethod, DocumentRequest } from './document-parser.js';
import { LibraryFulltext } from './fulltext.js';
import { MaterialFiles, type StoredMaterial } from './material-files.js';
import { MaterialReading, type PdfRequest } from './material-reading.js';
import { LibraryNotes } from './notes.js';
import { OrganizationEditor } from './organization.js';
import { RecordReceipts, requestFingerprint } from './record-receipts.js';
import { SavedSearches } from './saved-searches.js';
import * as tables from './schema.js';
import { LibraryTrash } from './trash.js';

type FileItem = { path: string; id: string; materialVersionId: string; sourceId: string | null };
type FormatMethod = 'editor.bibliographyConvert' | 'editor.references';
type FormatPort = { [M in FormatMethod]: (input: EditorInputs[M]) => Promise<EditorOutputs[M]> };

const timestamp = () => new Date().toISOString();
const within = (root: string, path: string) => {
  const part = relative(root, path);
  return part === '' || (!isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`));
};
const listPage = <T>(rows: T[], offset: number, limit: number) => {
  const selected: T[] = [];
  let bytes = 0;
  for (const row of rows.slice(0, limit)) {
    const size = Buffer.byteLength(JSON.stringify(row));
    if (selected.length && bytes + size > 524288) break;
    selected.push(row);
    bytes += size;
  }
  return {
    rows: selected,
    ...(rows.length > selected.length ? { nextOffset: offset + selected.length } : {}),
  };
};
const doiOf = (metadata: CslMetadata): string | null => {
  const doi = metadata.DOI?.trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .toLowerCase();
  if (!doi) return null;
  if (!/^10\.\d{4,9}\/\S+$/u.test(doi))
    throw new OperationError('invalidRequest', 'DOI 格式无效。');
  return doi;
};

export class LiteratureCatalog {
  private database: Database.Database | undefined;
  private store: ReturnType<typeof drizzle<typeof tables>> | undefined;
  private active = new Map<string, Promise<void>>();
  private readonly batchAuthorization = new Map<string, () => void>();
  private stopping = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private dirty = false;
  private backingUp: Promise<LibraryBackup> | undefined;
  readonly directory: string;
  private readonly materials: MaterialFiles;
  private readonly trashStore: LibraryTrash;
  private readonly noteStore: LibraryNotes;
  private readonly analysisStore: LibraryAnalyses;
  private readonly fulltext = new LibraryFulltext({
    database: () => {
      if (!this.database) throw new OperationError('unavailable', '文献库未打开。');
      return this.database;
    },
    access: (id, write) => this.recordAccess(id, write),
    revision: () => this.status().revision,
    source: (id) => {
      this.source(id);
    },
    note: (input) => this.note(input),
    attachment: async (id, signal) => {
      await this.materials.read(this.material(id), 0, 1, signal);
      this.material(id);
    },
    pdfInfo: (input, signal) => this.pdfInfo(input, signal),
    pdfPage: (input, signal) => this.readPdfPage(input, signal),
    documentInfo: (input, signal) => this.document('library.documentInfo', input, signal),
    documentSection: (input, signal) => this.document('library.readDocumentSection', input, signal),
  });
  private readonly queries = new CatalogQuery({
    database: () => this.db,
    access: (libraryId) => this.recordAccess(libraryId),
    revision: () => this.status().revision,
  });
  private readonly searches = new SavedSearches({
    database: () => this.db,
    access: (libraryId, write) => this.recordAccess(libraryId, write),
    query: () => this.queries,
    advance: () => this.putMeta('revision', String(this.status().revision + 1)),
    notify: () => {
      this.dirty = true;
      this.notify();
    },
  });
  private readonly organization = new OrganizationEditor({
    database: () => this.db,
    access: (libraryId, write) => this.recordAccess(libraryId, write),
    source: (id) => this.source(id),
    validate: (source) => this.validateSource(source),
    collections: (ids) => this.validateCollections(ids),
    tags: (tags) => this.validateTags(tags),
    write: (before, after) => {
      this.remember(before);
      this.writeSource(after);
    },
    advance: () => this.putMeta('revision', String(this.status().revision + 1)),
    notify: () => {
      this.dirty = true;
      this.notify();
    },
  });
  private readonly attachmentEditor = new AttachmentEditor({
    database: () => this.db,
    access: (id, write) => this.recordAccess(id, write),
    material: (id) => this.material(id),
    source: (id) => this.source(id),
    reparent: (id, sourceId) => this.fulltext.reparent(id, sourceId),
    attachCollections: (sourceId, ids) => {
      const row = this.db
        .select()
        .from(tables.sources)
        .where(eq(tables.sources.id, sourceId))
        .get();
      if (!row) throw new OperationError('notFound', '目标题录不存在。');
      const before = row.value;
      const collectionIds = [...new Set([...before.collectionIds, ...ids])];
      if (collectionIds.length === before.collectionIds.length) return;
      if (!Number.isSafeInteger(before.revision + 1))
        throw new OperationError('resourceLimit', '题录修订达到上限。');
      const after = {
        ...before,
        collectionIds,
        revision: before.revision + 1,
        updatedAt: timestamp(),
      };
      this.validateSource(after);
      this.remember(before);
      this.writeSource(after);
    },
    advance: () => this.putMeta('revision', String(this.status().revision + 1)),
    notify: () => {
      this.dirty = true;
      this.notify();
    },
  });
  editAttachment(input: LibraryInputs['library.editAttachment']) {
    return this.attachmentEditor.edit(input);
  }
  private readonly collectionEditor = new CollectionEditor({
    database: () => this.db,
    access: (id, write) => this.recordAccess(id ?? this.status().id, write),
    revision: () => this.status().revision,
    advance: () => this.putMeta('revision', String(this.status().revision + 1)),
    receiptSaved: () =>
      this.putMeta(
        'collectionReceiptsRevision',
        String(Number(this.meta('collectionReceiptsRevision') ?? 0) + 1),
      ),
    dirty: () => {
      this.dirty = true;
    },
    notify: () => this.notify(),
  });
  collection(input: LibraryInputs['library.collection']) {
    return this.collectionEditor.collection(input);
  }
  editCollection(input: LibraryInputs['library.editCollection'], actor: CallContext['principal']) {
    return this.collectionEditor.edit(input, actor);
  }
  collectionEditResult(input: LibraryInputs['library.collectionEditResult']) {
    return this.collectionEditor.result(input);
  }
  attachmentEditResult(input: LibraryInputs['library.attachmentEditResult']) {
    return this.attachmentEditor.result(input);
  }
  constructor(
    private readonly profile: string,
    private readonly notify: () => void,
    private readonly projectFiles?: ProjectMaterialPort,
    private readonly reading = new MaterialReading(),
  ) {
    this.directory = join(profile, 'library');
    this.materials = new MaterialFiles(this.directory);
    this.trashStore = new LibraryTrash({
      database: () => this.db,
      access: (id, write) => this.recordAccess(id, write),
      revision: () => this.status().revision,
      changed: () => this.changed(),
      materials: this.materials,
      notes: () => this.noteStore,
      analyses: () => this.analysisStore,
      discardIndex: (kind, id) => this.fulltext.discard(kind, id),
    });
    this.noteStore = new LibraryNotes({
      directory: this.directory,
      database: () => this.db,
      access: (id, write) => this.recordAccess(id, write),
      active: (kind, id) => this.trashStore.assertActive({ kind, id }),
      source: (id) => {
        this.source(id);
      },
      reading: (id) => this.readingRecord(id),
      changed: () => this.changed(),
    });
    this.analysisStore = new LibraryAnalyses({
      directory: this.directory,
      database: () => this.db,
      access: (id, write) => this.recordAccess(id, write),
      active: (kind, id) => this.trashStore.assertActive({ kind, id }),
      lifecycle: (sourceId, analysisId) =>
        JSON.stringify([
          this.trashStore.record({ kind: 'source', id: sourceId }),
          this.trashStore.record({ kind: 'analysis', id: analysisId }),
        ]),
      trashRevision: (id, contentRevision) => this.trashStore.analysisRevision(id, contentRevision),
      source: (id) => {
        this.source(id);
      },
      original: async (input) => {
        const evidence = input.provenance.original;
        const before = this.material(evidence.ref.attachmentId);
        const check = () => {
          if (
            evidence.ref.libraryId !== undefined &&
            evidence.ref.libraryId !== input.provenance.libraryId
          )
            throw new OperationError('instanceMismatch', '原文引用与分析来源库不符。');
          const current = this.material(evidence.ref.attachmentId);
          if (
            current.value.sourceId !== input.sourceId ||
            current.value.materialVersionId !== evidence.ref.materialVersionId ||
            evidence.basis !== current.value.materialVersionId ||
            current.hash !== before.hash ||
            current.fingerprint !== before.fingerprint
          )
            throw new OperationError('contentChanged', '原库材料身份或版本已变化。');
        };
        check();
        const state = await this.materials.status(before);
        check();
        if (state.state !== 'available')
          throw new OperationError('contentChanged', '原文材料当前不可核验。');
        return check;
      },
      sourceStatus: async (provenance) => {
        if (provenance.libraryId !== this.status().id) return { state: 'differentLibrary' };
        if (
          provenance.original.ref.libraryId !== undefined &&
          provenance.original.ref.libraryId !== provenance.libraryId
        )
          return { state: 'differentLibrary' };
        try {
          const material = this.material(provenance.original.ref.attachmentId);
          if (
            material.value.materialVersionId !== provenance.original.ref.materialVersionId ||
            provenance.original.basis !== material.value.materialVersionId
          )
            return { state: 'changed' };
          const result = await this.materials.status(material);
          const current = this.material(provenance.original.ref.attachmentId);
          if (current.value.materialVersionId !== material.value.materialVersionId)
            return { state: 'changed' };
          return { state: result.state };
        } catch (error) {
          if (error instanceof OperationError && error.code === 'objectDeleted')
            return { state: 'deleted', error: failure(error) };
          return { state: 'unavailable', error: failure(error) };
        }
      },
      changed: () => this.changed(),
    });
  }
  private get db() {
    if (!this.store) throw new OperationError('unavailable', '文献库尚未打开。');
    return this.store;
  }
  private meta(key: string): string | undefined {
    return this.db.select().from(tables.libraryMeta).where(eq(tables.libraryMeta.key, key)).get()
      ?.value;
  }
  private putMeta(key: string, value: string): void {
    this.db
      .insert(tables.libraryMeta)
      .values({ key, value })
      .onConflictDoUpdate({ target: tables.libraryMeta.key, set: { value } })
      .run();
  }
  async initialize(): Promise<void> {
    await privateDirectory(this.directory);
    await this.materials.initialize();
    await this.noteStore.initialize();
    await this.analysisStore.initialize();
    const path = join(this.directory, 'library.sqlite');
    const stats = await lstat(path).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (stats && (!stats.isFile() || stats.isSymbolicLink()))
      throw new OperationError('permissionDenied', '文献数据库路径不安全。');
    const database = new Database(path);
    database.function('scholoom_search_fold', (value: unknown) => this.queries.fold(value));
    database.function('scholoom_search_text', (value: unknown) => this.queries.text(value));
    database.function('scholoom_search_check', () => this.queries.checkBudget());
    try {
      database.pragma('journal_mode = WAL');
      database.pragma('busy_timeout = 1000');
      if (database.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('corrupt');
      const version = Number(database.pragma('user_version', { simple: true }));
      if (version > 13) throw new Error('newer schema');
      if (version < 13) {
        if (stats)
          await database.backup(
            join(
              this.directory,
              version < 2 ? 'before-migration.sqlite' : `before-migration-v${version}.sqlite`,
            ),
          );
        migrate(drizzle(database), {
          migrationsFolder: fileURLToPath(new URL('./migrations/', import.meta.url)),
        });
        database.pragma('user_version = 13');
      }
      this.database = database;
      this.store = drizzle(database, { schema: tables });
      this.fulltext.initialize();
      if (!this.meta('identity')) this.putMeta('identity', randomUUID());
      if (!this.meta('grants'))
        this.putMeta(
          'grants',
          JSON.stringify({ read: true, write: false, send: false, autoBackup: true }),
        );
      for (const { id, value } of this.db
        .select()
        .from(tables.batches)
        .where(sql`json_extract(${tables.batches.value}, '$.state') IN ('queued','running')`)
        .all())
        this.db
          .update(tables.batches)
          .set({
            value: {
              ...value,
              state: 'interrupted',
              error: {
                code: 'outcomeUnknown',
                message: '上次执行未确认结束，请显式继续未执行项。',
              },
            },
          })
          .where(eq(tables.batches.id, id))
          .run();
      this.dirty =
        Number(this.meta('lastBackupRevision') ?? -1) < this.status().revision ||
        (this.meta('collectionReceiptsRevision') ?? '0') !==
          (this.meta('lastBackupCollectionReceiptsRevision') ?? '0');
      this.timer = setInterval(() => {
        void this.autoBackup().catch(() => {});
      }, 300000);
      this.timer.unref();
    } catch {
      database.close();
      this.database = undefined;
      this.store = undefined;
      throw new OperationError('unavailable', '文献库损坏或版本不兼容；已停止写入并保留现场。');
    }
  }
  status(): LibraryStatus {
    return {
      id: this.meta('identity') ?? '',
      ...JSON.parse(this.meta('grants') ?? '{}'),
      revision: Number(this.meta('revision') ?? 0),
    };
  }
  checkSelection(input: { libraryId: string }): void {
    this.check('read');
    this.check('send');
    if (input.libraryId !== this.status().id)
      throw new OperationError('instanceMismatch', '文献库身份已变化。');
  }
  private recordAccess(libraryId: string, write = false): void {
    this.check('read');
    if (write) this.check('write');
    if (libraryId !== this.status().id)
      throw new OperationError('instanceMismatch', '文献库身份已变化。');
  }
  createSourceInstance(
    input: LibraryInputs['library.createSourceInstance'],
  ): LibraryOutputs['library.createSourceInstance'] {
    this.recordAccess(input.libraryId, true);
    if (!validateLibrary('library.createSourceInstance', 'params', input))
      throw new OperationError('invalidRequest', '来源实例请求无效。');
    const before = this.db
      .select()
      .from(tables.sourceInstances)
      .where(eq(tables.sourceInstances.requestId, input.requestId))
      .get();
    if (before) {
      if (!isDeepStrictEqual(JSON.parse(before.request), input))
        throw new OperationError('invalidRequest', '请求身份已用于其他内容。');
      return { id: before.id, libraryId: input.libraryId, label: before.label };
    }
    const value = {
      id: randomUUID(),
      requestId: input.requestId,
      request: JSON.stringify(input),
      label: input.label,
    };
    this.db.insert(tables.sourceInstances).values(value).run();
    this.changed();
    return { id: value.id, libraryId: input.libraryId, label: value.label };
  }
  record(input: LibraryInputs['library.record']): LibraryOutputs['library.record'] {
    this.recordAccess(input.libraryId);
    const source = this.source(input.sourceId),
      offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const key = this.db
      .select()
      .from(tables.citationKeys)
      .where(eq(tables.citationKeys.sourceId, input.sourceId))
      .get();
    const rows = this.db
      .select()
      .from(tables.originalRecords)
      .where(eq(tables.originalRecords.sourceId, input.sourceId))
      .orderBy(asc(tables.originalRecords.identity))
      .offset(offset)
      .limit(limit + 1)
      .all();
    const page = listPage(
      rows.map((row) => row.value),
      offset,
      limit,
    );
    return {
      sourceId: source.id,
      revision: source.revision,
      citationKey: key ? { value: key.value, pinned: key.pinned } : null,
      originals: page.rows,
      ...(page.nextOffset === undefined ? {} : { nextOffset: page.nextOffset }),
    };
  }
  recordHistory(
    input: LibraryInputs['library.recordHistory'],
  ): LibraryOutputs['library.recordHistory'] {
    this.recordAccess(input.libraryId);
    this.source(input.sourceId);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.recordHistory)
      .where(eq(tables.recordHistory.sourceId, input.sourceId))
      .orderBy(desc(tables.recordHistory.seq))
      .offset(offset)
      .limit(limit + 1)
      .all();
    const page = listPage(
      rows.map(({ revision, kind, value }) => ({ revision, kind, value })),
      offset,
      limit,
    );
    return {
      records: page.rows,
      ...(page.nextOffset === undefined ? {} : { nextOffset: page.nextOffset }),
    };
  }
  commitResult(
    input: LibraryInputs['library.commitResult'],
  ): LibraryOutputs['library.commitResult'] {
    this.recordAccess(input.libraryId);
    return (
      new RecordReceipts(this.db).get('authority', input.requestId) ?? {
        requestId: input.requestId,
        state: 'notFound',
      }
    );
  }
  commitRecords(input: LibraryInputs['library.commitRecords'], notify = true): RecordReceipt {
    this.recordAccess(input.libraryId, true);
    if (
      !validateLibrary('library.commitRecords', 'params', input) ||
      Buffer.byteLength(JSON.stringify(input)) > recordLimits.requestBytes
    )
      throw new OperationError('invalidRequest', '原子题录请求超出范围或字节上限。');
    const receipts = new RecordReceipts(this.db);
    const previous = receipts.get('authority', input.requestId, input);
    if (previous) return previous;
    let receipt: RecordReceipt;
    try {
      receipt = this.db.transaction(() => {
        this.recordAccess(input.libraryId, true);
        if (new Set(input.changes.map((change) => change.sourceId)).size !== input.changes.length)
          throw new OperationError('invalidRequest', '同一事务不能重复修改一个条目。');
        const plans = input.changes.map((change) => {
          const before = this.source(change.sourceId);
          if (change.revision !== before.revision)
            throw new OperationError('contentChanged', '题录已变化，请重新读取。');
          if (change.metadata) this.validateMetadata(change.metadata);
          const keyBefore = this.db
            .select()
            .from(tables.citationKeys)
            .where(eq(tables.citationKeys.sourceId, before.id))
            .get();
          const preserve = change.key?.intent === 'candidate' && keyBefore !== undefined;
          if (change.key && change.key.value === null && change.key.pinned)
            throw new OperationError('invalidRequest', '空键不能固定。');
          const keyAfter =
            !change.key || preserve
              ? keyBefore
              : change.key.value === null
                ? undefined
                : {
                    sourceId: before.id,
                    value: change.key.value,
                    normalized: change.key.value.normalize('NFC').toLowerCase(),
                    pinned: change.key.intent === 'explicit' ? change.key.pinned : false,
                  };
          if (keyAfter && !keyAfter.value.trim())
            throw new OperationError('invalidRequest', '正式键不能空白。');
          let originalIdentity: string | undefined;
          if (change.original) {
            if (Buffer.byteLength(JSON.stringify(change.original)) > recordLimits.originalBytes)
              throw new OperationError('resourceLimit', '单份原值超过字节上限。');
            const { instanceId, libraryLocator, objectKey } = change.original.identity;
            if (
              !this.db
                .select()
                .from(tables.sourceInstances)
                .where(eq(tables.sourceInstances.id, instanceId))
                .get()
            )
              throw new OperationError('notFound', '来源实例未登记。');
            originalIdentity = JSON.stringify([instanceId, libraryLocator, objectKey]);
            const linked = this.db
              .select()
              .from(tables.originalRecords)
              .where(eq(tables.originalRecords.identity, originalIdentity))
              .get();
            if (linked && linked.sourceId !== before.id)
              throw new OperationError(
                'targetAmbiguous',
                '来源对象已关联其他条目，不能自动重绑定。',
              );
            const count =
              this.db
                .select({ count: sql<number>`count(*)` })
                .from(tables.originalRecords)
                .where(eq(tables.originalRecords.sourceId, before.id))
                .get()?.count ?? 0;
            if (!linked && count >= 100)
              throw new OperationError('resourceLimit', '条目来源超过上限。');
          }
          return { change, before, keyBefore, keyAfter, preserve, originalIdentity };
        });
        const originalIdentities = plans.flatMap((plan) =>
          plan.originalIdentity ? [plan.originalIdentity] : [],
        );
        if (new Set(originalIdentities).size !== originalIdentities.length)
          throw new OperationError('targetAmbiguous', '同一来源对象不能在事务中关联多个条目。');
        const finalKeys = new Set<string>();
        for (const plan of plans)
          if (plan.keyAfter) {
            if (finalKeys.has(plan.keyAfter.normalized))
              throw new OperationError('targetAmbiguous', '正式引用键冲突。');
            finalKeys.add(plan.keyAfter.normalized);
            const owner = this.db
              .select()
              .from(tables.citationKeys)
              .where(eq(tables.citationKeys.normalized, plan.keyAfter.normalized))
              .get();
            if (
              owner &&
              owner.sourceId !== plan.before.id &&
              !plans.some(
                (item) =>
                  item.before.id === owner.sourceId &&
                  item.keyAfter?.normalized !== owner.normalized,
              )
            )
              throw new OperationError('targetAmbiguous', '正式引用键冲突。');
          }
        // Remove changed keys together so valid atomic key exchanges do not hit intermediate conflicts.
        for (const plan of plans)
          if (plan.change.key && !plan.preserve)
            this.db
              .delete(tables.citationKeys)
              .where(eq(tables.citationKeys.sourceId, plan.before.id))
              .run();
        const results = plans.map(
          ({ change, before, keyBefore, keyAfter, preserve, originalIdentity }) => {
            if (change.key && !preserve) {
              this.db
                .insert(tables.recordHistory)
                .values({
                  sourceId: before.id,
                  revision: before.revision,
                  kind: 'key',
                  value: keyBefore ? { value: keyBefore.value, pinned: keyBefore.pinned } : null,
                })
                .run();
              if (keyAfter) this.db.insert(tables.citationKeys).values(keyAfter).run();
            }
            if (change.original && originalIdentity) {
              const previous = this.db
                .select()
                .from(tables.originalRecords)
                .where(eq(tables.originalRecords.identity, originalIdentity))
                .get();
              this.db
                .insert(tables.recordHistory)
                .values({
                  sourceId: before.id,
                  revision: before.revision,
                  kind: 'original',
                  value: previous?.value ?? null,
                })
                .run();
              this.db
                .insert(tables.originalRecords)
                .values({ identity: originalIdentity, sourceId: before.id, value: change.original })
                .onConflictDoUpdate({
                  target: tables.originalRecords.identity,
                  set: { value: change.original },
                })
                .run();
            }
            this.remember(before);
            const after = {
              ...before,
              ...(change.metadata
                ? { metadata: change.metadata, metadataOrigin: 'provided' as const }
                : {}),
              revision: before.revision + 1,
              updatedAt: timestamp(),
            };
            this.writeSource(after);
            return {
              sourceId: before.id,
              revision: after.revision,
              ...(change.key
                ? { keyCandidate: preserve ? ('preserved' as const) : ('accepted' as const) }
                : {}),
            };
          },
        );
        const value: RecordReceipt = { requestId: input.requestId, state: 'committed', results };
        receipts.save('authority', input, value);
        this.putMeta('revision', String(this.status().revision + 1));
        return value;
      });
    } catch (error) {
      receipt = { requestId: input.requestId, state: 'rejected', error: failure(error) };
      receipts.save('authority', input, receipt);
      return receipt;
    }
    this.dirty = true;
    if (notify) this.notify();
    return receipt;
  }
  organize(input: OrganizationInputs['library.organize']): OrganizationOutputs['library.organize'] {
    return this.organization.organize(input);
  }
  organizationResult(
    input: OrganizationInputs['library.organizationResult'],
  ): OrganizationOutputs['library.organizationResult'] {
    return this.organization.result(input);
  }
  organizationEdit(
    input: OrganizationInputs['library.organizationEdit'],
  ): OrganizationOutputs['library.organizationEdit'] {
    return this.organization.edit(input);
  }
  revertOrganization(
    input: OrganizationInputs['library.revertOrganization'],
  ): OrganizationOutputs['library.revertOrganization'] {
    return this.organization.revert(input);
  }
  selection(
    input: LibraryModuleInputs['library.selection'],
  ): LibraryModuleOutputs['library.selection'] {
    this.checkSelection(input);
    if (!isCatalogSelectionInput(input))
      throw new OperationError('invalidRequest', '题录选择不符合契约。');
    const items = input.items.map((item) => {
      this.trashStore.assertActive({ kind: 'source', id: item.sourceId });
      const row = this.db
        .select({ revision: sql<number>`json_extract(${tables.sources.value}, '$.revision')` })
        .from(tables.sources)
        .where(eq(tables.sources.id, item.sourceId))
        .get();
      if (!row) throw new OperationError('notFound', '所选题录不存在。');
      return {
        ...item,
        currentRevision: row.revision,
        state: item.observedRevision === row.revision ? ('current' as const) : ('changed' as const),
      };
    });
    this.checkSelection(input);
    return { libraryId: input.libraryId, libraryRevision: this.status().revision, items };
  }
  grant(input: LibraryInputs['library.grant']): LibraryStatus {
    this.putMeta('grants', JSON.stringify(input));
    this.changed();
    return this.status();
  }
  check(kind: 'read' | 'write' | 'send'): void {
    if (this.stopping) throw new OperationError('shuttingDown', '文献库正在停止。');
    if (!this.status()[kind])
      throw new OperationError('permissionDenied', `文献库${kind}尚未授权。`);
  }
  private changed(): void {
    this.putMeta('revision', String(Number(this.meta('revision') ?? 0) + 1));
    this.dirty = true;
    this.notify();
  }
  private source(id: string): LibrarySource {
    this.trashStore.assertActive({ kind: 'source', id });
    const row = this.db.select().from(tables.sources).where(eq(tables.sources.id, id)).get();
    if (!row) throw new OperationError('notFound', '文献条目不存在。');
    return row.value;
  }
  get(id: string): LibrarySource {
    this.check('read');
    return this.withAttachments(this.source(id));
  }
  private withAttachments(source: LibrarySource): LibrarySource {
    const states = this.db.get<{
      attachmentState: LibrarySource['attachmentState'];
      analysisState: LibrarySource['analysisState'];
    }>(
      sql`SELECT ${attachmentStateExpression(sql`${source.id}`)} AS attachmentState, ${analysisStateExpression(sql`${source.id}`)} AS analysisState`,
    );
    return {
      ...source,
      ...states,
      collectionIds: visibleCollectionIds(this.db, source.collectionIds),
    };
  }
  list(input: LibraryInputs['library.list']): LibraryOutputs['library.list'] {
    this.check('read');
    return this.queries.list(input);
  }
  search(input: LibrarySearchInputs['library.search']): LibrarySearchOutputs['library.search'] {
    return this.queries.search(input);
  }
  searchFulltext(
    input: FulltextInputs['library.searchFulltext'],
    authorize?: () => void,
    signal?: AbortSignal,
  ) {
    return this.fulltext.search(input, authorize, signal);
  }
  fulltextStatus(input: FulltextInputs['library.fulltextStatus']) {
    return this.fulltext.status(input);
  }
  fulltextJob(input: FulltextInputs['library.fulltextJob']) {
    return this.fulltext.job(input);
  }
  prepareFulltext(
    input: FulltextInputs['library.prepareFulltext'],
    actor: CallContext['principal'],
    authorize?: () => void,
  ) {
    return this.fulltext.prepare(input, actor, authorize);
  }
  cancelFulltext(input: FulltextInputs['library.cancelFulltext']) {
    return this.fulltext.cancel(input);
  }
  savedSearches(input: LibrarySearchInputs['library.savedSearches']) {
    return this.searches.list(input);
  }
  savedSearch(input: LibrarySearchInputs['library.savedSearch']) {
    return this.searches.get(input);
  }
  saveSearch(input: LibrarySearchInputs['library.saveSearch'], actor: CallContext['principal']) {
    return this.searches.save(input, actor);
  }
  deleteSavedSearch(
    input: LibrarySearchInputs['library.deleteSavedSearch'],
    actor: CallContext['principal'],
  ) {
    return this.searches.delete(input, actor);
  }
  searchResult(input: LibrarySearchInputs['library.searchResult']) {
    return this.searches.result(input);
  }
  private validateMetadata(value: unknown): CslMetadata {
    if (
      !isCslMetadata(value) ||
      !value.title.trim() ||
      Buffer.byteLength(JSON.stringify(value)) > 16384
    )
      throw new OperationError('invalidRequest', '题录需非空 title，单条不超过16KiB。');
    doiOf(value);
    return value;
  }
  private validateCollections(ids: string[]): void {
    for (const id of ids) readCollection(this.db, id);
  }
  private validateSource(source: LibrarySource): void {
    this.validateMetadata(source.metadata);
    if (
      [source.tags, source.collectionIds, source.relatedIds, source.origins].some(
        (values) => values.length > 100,
      )
    )
      throw new OperationError('resourceLimit', '条目关系或来源超过当前上限，请核查已有记录。');
  }
  private validateTags(tags: string[]): void {
    if (tags.some((tag) => !tag.trim() || tag.length > 100))
      throw new OperationError('invalidRequest', '标签需非空且不超过100字符。');
  }
  private writeSource(source: LibrarySource): void {
    this.validateSource(source);
    this.db
      .insert(tables.sources)
      .values({
        id: source.id,
        doi: doiOf(source.metadata),
        version: source.version,
        value: source,
      })
      .onConflictDoUpdate({
        target: tables.sources.id,
        set: { doi: doiOf(source.metadata), version: source.version, value: source },
      })
      .run();
  }
  private remember(source: LibrarySource): void {
    this.db.insert(tables.history).values({ sourceId: source.id, value: source }).run();
  }
  update(input: LibraryInputs['library.update']): LibrarySource {
    this.check('read');
    this.check('write');
    this.validateMetadata(input.metadata);
    this.validateTags(input.tags);
    return this.db.transaction(() => {
      const before = this.source(input.sourceId);
      if (before.revision !== input.revision)
        throw new OperationError('contentChanged', '题录已变化，请重新读取。');
      if (input.relatedIds.includes(before.id))
        throw new OperationError('invalidRequest', '版本不能关联自身。');
      for (const id of input.relatedIds) this.source(id);
      const duplicate =
        doiOf(input.metadata) && before.version !== 'unspecified'
          ? this.db
              .select()
              .from(tables.sources)
              .where(
                and(
                  eq(tables.sources.doi, doiOf(input.metadata) ?? ''),
                  eq(tables.sources.version, before.version),
                  eq(tables.sources.active, true),
                ),
              )
              .get()
          : undefined;
      if (duplicate && duplicate.id !== before.id)
        throw new OperationError('targetAmbiguous', '该DOI及版本已有条目，请核查而非覆盖。');
      const after: LibrarySource = {
        ...before,
        metadata: input.metadata,
        metadataOrigin: 'provided',
        tags: input.tags,
        collectionIds: mergeCollectionIds(this.db, before.collectionIds, input.collectionIds),
        relatedIds: input.relatedIds,
        revision: before.revision + 1,
        updatedAt: timestamp(),
      };
      for (const id of new Set([...before.relatedIds, ...after.relatedIds])) {
        const related = this.source(id),
          include = after.relatedIds.includes(id);
        const ids = related.relatedIds.filter((item) => item !== before.id);
        if (include) ids.push(before.id);
        if (!isDeepStrictEqual(ids, related.relatedIds)) {
          this.remember(related);
          this.writeSource({
            ...related,
            relatedIds: ids,
            revision: related.revision + 1,
            updatedAt: timestamp(),
          });
        }
      }
      this.remember(before);
      this.writeSource(after);
      this.changed();
      return this.withAttachments(after);
    });
  }
  collections(input: LibraryInputs['library.collections']) {
    return this.collectionEditor.list(input);
  }
  saveCollection(input: LibraryInputs['library.saveCollection']) {
    return this.collectionEditor.create(input);
  }
  history(input: LibraryInputs['library.history']): LibraryOutputs['library.history'] {
    this.check('read');
    this.source(input.sourceId);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.history)
      .where(eq(tables.history.sourceId, input.sourceId))
      .orderBy(desc(tables.history.seq))
      .limit(limit + 1)
      .offset(offset)
      .all();
    const page = listPage(
      rows.map((r) => r.value),
      offset,
      limit,
    );
    return {
      sources: page.rows,
      ...(page.nextOffset !== undefined ? { nextOffset: page.nextOffset } : {}),
    };
  }
  async ingestFormatted(
    input: LibraryInputs['library.ingest'],
    port: FormatPort,
    authorize?: () => void,
  ): Promise<LibraryBatch> {
    authorize?.();
    this.check('read');
    this.check('write');
    if (
      !validateLibrary('library.ingest', 'params', input) ||
      Buffer.byteLength(input.json) > 262144
    )
      throw new OperationError('invalidRequest', '题录格式输入无效或超限。');
    const old = this.db
      .select()
      .from(tables.batches)
      .where(eq(tables.batches.id, input.batchId))
      .get();
    if (old) {
      const request = { kind: 'metadata' as const, input };
      if (
        old.requestHash
          ? old.requestHash !== requestFingerprint(request)
          : !isDeepStrictEqual(old.request, request)
      )
        throw new OperationError('invalidRequest', '批次身份已用于不同输入。');
      return old.value;
    }
    if (!input.format || input.format === 'csljson') {
      const batch = this.ingest(input);
      if (authorize) this.batchAuthorization.set(batch.id, authorize);
      return batch;
    }
    const result = await port['editor.bibliographyConvert']({
      content: input.json,
      from: input.format,
      to: 'csljson',
    });
    this.check('read');
    this.check('write');
    authorize?.();
    const accepted = this.db
      .select({ id: tables.batches.id })
      .from(tables.batches)
      .where(eq(tables.batches.id, input.batchId))
      .get();
    const batch = this.ingest(input, result);
    if (!accepted && authorize) this.batchAuthorization.set(batch.id, authorize);
    return batch;
  }
  async format(
    input: LibraryInputs['library.format'],
    port: FormatPort,
  ): Promise<LibraryOutputs['library.format']> {
    this.recordAccess(input.libraryId);
    if (!validateLibrary('library.format', 'params', input))
      throw new OperationError('invalidRequest', '所选题录输出请求无效。');
    if (new Set(input.selection.map((item) => item.sourceId)).size !== input.selection.length)
      throw new OperationError('invalidRequest', '不能重复选择同一题录。');
    const verify = () => {
      this.recordAccess(input.libraryId);
      return input.selection.map((item) => {
        const source = this.source(item.sourceId);
        if (source.revision !== item.revision)
          throw new OperationError('contentChanged', '所选题录已变化，请重新选择。');
        return source;
      });
    };
    const sources = verify();
    const metadata = sources.map((source) => {
      const key = this.record({ libraryId: input.libraryId, sourceId: source.id, limit: 1 })
        .citationKey?.value;
      if (input.format === 'ris' && !key)
        throw new OperationError(
          'invalidRequest',
          'RIS 导出需要已保存的正式引用键；请先明确设置引用键。',
        );
      if (input.format === 'bibtex' && (!key || /[\s,{}()="\\#%]/u.test(key)))
        throw new OperationError(
          'invalidRequest',
          'BibTeX 导出需要可表达的正式引用键；请先明确设置引用键。',
        );
      return { ...source.metadata, id: key ?? source.id };
    });
    const json = JSON.stringify(metadata);
    if (Buffer.byteLength(json) > 262144)
      throw new OperationError('tooLarge', '所选题录超过256KiB，请减少选择。');
    let result: LibraryOutputs['library.format'];
    if (input.format === 'citation' || input.format === 'bibliography') {
      if (!input.style || !input.language)
        throw new OperationError('invalidRequest', '请选择本机 CSL 样式及语言。');
      result = await port['editor.references']({
        json,
        style: input.style,
        language: input.language,
        kind: input.format,
      });
    } else {
      result = await port['editor.bibliographyConvert']({
        content: json,
        from: 'csljson',
        to: input.format,
      });
    }
    verify();
    return result;
  }
  ingest(
    input: LibraryInputs['library.ingest'],
    converted?: EditorOutputs['editor.bibliographyConvert'],
  ): LibraryBatch {
    this.check('write');
    if (
      Buffer.byteLength(input.json) > 262144 ||
      !input.version.trim() ||
      input.version.length > 200 ||
      input.origin.length > 200
    )
      throw new OperationError('tooLarge', '题录批次/版本/来源超过限制。');
    let parsed: unknown;
    try {
      parsed = JSON.parse(converted?.text ?? input.json);
    } catch {
      throw new OperationError('invalidRequest', 'CSL JSON 文本无法解析。');
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    if (!items.length || items.length > 1000)
      throw new OperationError('invalidRequest', '批次应包含1至1000条题录。');
    return this.accept({ kind: 'metadata', input }, items, converted?.warnings);
  }
  importFiles(input: LibraryInputs['library.importFiles']): LibraryBatch {
    if (!validateLibrary('library.importFiles', 'params', input))
      throw new OperationError('invalidRequest', '本地文件批次输入无效。');
    return this.acceptFiles(input, input.paths);
  }
  async importProjectFiles(
    input: LibraryInputs['library.importProjectFiles'],
    agent = true,
  ): Promise<LibraryBatch> {
    if (!validateLibrary('library.importProjectFiles', 'params', input))
      throw new OperationError('invalidRequest', '项目文件批次输入无效。');
    await this.checkProject(input.projectId, agent);
    return this.acceptFiles(input, input.projectPaths, agent);
  }
  private acceptFiles(
    input: LibraryInputs['library.importFiles'] | LibraryInputs['library.importProjectFiles'],
    paths: string[],
    agent?: boolean,
  ): LibraryBatch {
    this.check('write');
    if (!input.purpose.trim()) throw new OperationError('invalidRequest', '附件用途不能为空。');
    return this.accept(
      { kind: 'files', input, ...(agent !== undefined ? { agent } : {}) },
      paths.map(
        (path): FileItem => ({
          path,
          id: randomUUID(),
          materialVersionId: randomUUID(),
          sourceId: input.sourceId === null ? null : (input.sourceId ?? randomUUID()),
        }),
      ),
    );
  }
  private accept(
    request: tables.LibraryBatchRequest,
    items: unknown[],
    warnings?: string[],
  ): LibraryBatch {
    this.check('write');
    const input = request.input;
    const old = this.db
      .select()
      .from(tables.batches)
      .where(eq(tables.batches.id, input.batchId))
      .get();
    if (old) {
      if (
        old.requestHash
          ? old.requestHash !== requestFingerprint(request)
          : !isDeepStrictEqual(old.request, request)
      )
        throw new OperationError('invalidRequest', '批次身份已用于不同输入。');
      return old.value;
    }
    if (request.kind === 'files' && request.input.sourceId) this.source(request.input.sourceId);
    if (!input.version.trim() || input.version.length > 200 || input.origin.length > 200)
      throw new OperationError('invalidRequest', '版本或来源无效。');
    this.validateCollections(input.collectionIds ?? []);
    const label = input.version.trim();
    const value: LibraryBatch = {
      id: input.batchId,
      kind: request.kind,
      state: 'queued',
      total: items.length,
      processed: 0,
      failed: 0,
      origin: input.origin,
      version: label.toLowerCase() === 'unspecified' ? 'unspecified' : label,
      createdAt: timestamp(),
      ...(warnings?.length ? { warnings } : {}),
    };
    this.db.transaction(() => {
      this.db.insert(tables.batches).values({ id: value.id, value, request }).run();
      for (const [index, item] of items.entries())
        this.db
          .insert(tables.entries)
          .values({
            batchId: value.id,
            position: index,
            input: item,
            value: { index, state: 'pending', conflicts: [] },
          })
          .run();
      this.changed();
    });
    this.schedule(value.id);
    return value;
  }
  private material(id: string): StoredMaterial {
    this.trashStore.assertActive({ kind: 'attachment', id });
    const row = this.db
      .select()
      .from(tables.attachments)
      .where(eq(tables.attachments.id, id))
      .get();
    if (!row) throw new OperationError('notFound', '附件不存在。');
    if (row.sourceId !== null) this.source(row.sourceId);
    return this.localMaterial(row.value);
  }
  private localMaterial(record: StoredMaterial): StoredMaterial {
    return record.value.storage === 'managed'
      ? { ...record, path: join(this.materials.directory, record.value.id) }
      : record;
  }
  private publicAttachment(value: LibraryOutputs['library.attachment']) {
    return {
      ...value,
      libraryId: this.status().id,
      collectionIds: visibleCollectionIds(this.db, value.collectionIds ?? []),
    };
  }
  async attachment(attachmentId: string): Promise<LibraryOutputs['library.attachment']> {
    this.check('read');
    const result = await this.materials.status(this.material(attachmentId));
    this.check('read');
    this.material(attachmentId);
    return this.publicAttachment(result);
  }
  async attachments(
    input: LibraryInputs['library.attachments'],
  ): Promise<LibraryOutputs['library.attachments']> {
    this.check('read');
    if (input.sourceId !== null) this.source(input.sourceId);
    if (input.collectionId) readCollection(this.db, input.collectionId);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      throw new OperationError('invalidRequest', '附件分页范围无效。');
    const rows = this.db
      .select()
      .from(tables.attachments)
      .where(
        and(
          input.sourceId === null
            ? isNull(tables.attachments.sourceId)
            : eq(tables.attachments.sourceId, input.sourceId),
          eq(tables.attachments.active, true),
          input.collectionId
            ? sql`EXISTS (SELECT 1 FROM json_each(json_extract(${tables.attachments.value}, '$.value.collectionIds')) WHERE value = ${input.collectionId})`
            : undefined,
        ),
      )
      .orderBy(asc(tables.attachments.id))
      .limit(limit + 1)
      .offset(offset)
      .all();
    const attachments = await Promise.all(
      rows.slice(0, limit).map((row) => this.materials.status(this.localMaterial(row.value))),
    );
    this.check('read');
    if (input.sourceId !== null) this.source(input.sourceId);
    for (const attachment of attachments) this.material(attachment.id);
    return {
      attachments: attachments.map((value) => this.publicAttachment(value)),
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  async readAttachment(
    input: LibraryInputs['library.readAttachment'],
  ): Promise<LibraryOutputs['library.readAttachment']> {
    this.check('read');
    const material = this.material(input.attachmentId),
      offset = input.offset ?? 0;
    const bytes = await this.materials.read(material, offset, input.limit ?? 65536);
    this.check('read');
    this.material(input.attachmentId);
    return {
      attachmentId: material.value.id,
      materialVersionId: material.value.materialVersionId,
      byteLength: material.byteLength,
      offset,
      base64: bytes.toString('base64'),
      ...(offset + bytes.length < material.byteLength ? { nextOffset: offset + bytes.length } : {}),
    };
  }
  private async readMaterial<T>(
    attachmentId: string,
    materialVersionId: string,
    request: PdfRequest | DocumentRequest,
    signal?: AbortSignal,
    waitForCapacity = true,
  ): Promise<T> {
    this.check('read');
    const material = this.material(attachmentId);
    if (material.value.materialVersionId !== materialVersionId)
      throw new OperationError('contentChanged', '材料版本不同。');
    const result = await this.reading.run<T>(
      async (signal) => {
        this.check('read');
        return this.materials.snapshot(material, signal);
      },
      request,
      {
        signal,
        waitForCapacity,
        verify: async (_value, signal) => {
          await this.materials.read(this.material(attachmentId), 0, 1, signal);
          signal.throwIfAborted();
          this.check('read');
          this.material(attachmentId);
        },
      },
    );
    this.check('read');
    if (this.material(attachmentId).value.materialVersionId !== materialVersionId)
      throw new OperationError('contentChanged', '材料版本已变化。');
    return result;
  }
  async pdfInfo(
    input: LibraryInputs['library.pdfInfo'],
    signal?: AbortSignal,
    waitForCapacity = true,
  ): Promise<LibraryOutputs['library.pdfInfo']> {
    if (!validateLibrary('library.pdfInfo', 'params', input))
      throw new OperationError('invalidRequest', 'PDF引用无效。');
    return {
      ...input,
      ...(await this.readMaterial<{ pageCount: number }>(
        input.attachmentId,
        input.materialVersionId,
        {
          kind: 'info',
        },
        signal,
        waitForCapacity,
      )),
    };
  }
  async readPdfPage(
    input: LibraryInputs['library.readPdfPage'],
    signal?: AbortSignal,
    waitForCapacity = true,
  ): Promise<LibraryOutputs['library.readPdfPage']> {
    if (!validateLibrary('library.readPdfPage', 'params', input))
      throw new OperationError('invalidRequest', 'PDF读取范围无效。');
    return {
      attachmentId: input.attachmentId,
      materialVersionId: input.materialVersionId,
      ...(await this.readMaterial<
        Omit<LibraryOutputs['library.readPdfPage'], 'attachmentId' | 'materialVersionId'>
      >(
        input.attachmentId,
        input.materialVersionId,
        {
          kind: 'text',
          pageIndex: input.pageIndex,
          ...(input.offset === undefined ? {} : { offset: input.offset }),
          ...(input.limit === undefined ? {} : { limit: input.limit }),
        },
        signal,
        waitForCapacity,
      )),
    };
  }
  async document<M extends DocumentMethod>(
    method: M,
    input: DocumentInputs[M],
    signal?: AbortSignal,
    waitForCapacity = true,
  ): Promise<DocumentOutputs[M]> {
    if (!validateLibrary(method, 'params', input))
      throw new OperationError('invalidRequest', '文档引用或读取范围无效。');
    this.check('read');
    const name = this.material(input.attachmentId).value.originalName;
    const format = /\.epub$/i.test(name) ? 'epub' : /\.html?$/i.test(name) ? 'html' : undefined;
    if (!format) throw new OperationError('invalidRequest', '材料不是支持的EPUB或HTML。');
    const { attachmentId, materialVersionId, ...parameters } = input;
    const request = { kind: 'document', format, method, input: parameters } as DocumentRequest;
    const parsed = await this.readMaterial<
      Omit<DocumentOutputs[M], 'attachmentId' | 'materialVersionId'>
    >(input.attachmentId, input.materialVersionId, request, signal, waitForCapacity);
    const result = { ...parsed, attachmentId, materialVersionId } as DocumentOutputs[M];
    if (
      !validateLibrary(method, 'result', result) ||
      result.attachmentId !== input.attachmentId ||
      result.materialVersionId !== input.materialVersionId
    )
      throw new OperationError('unavailable', '文档解析结果不符合共同契约。');
    return result;
  }
  async relocateAttachment(
    input: LibraryInputs['library.relocateAttachment'],
  ): Promise<LibraryOutputs['library.relocateAttachment']> {
    this.check('read');
    this.check('write');
    const record = this.material(input.attachmentId);
    const updated = await this.materials.relocate(record, input.path);
    this.check('read');
    this.check('write');
    // 保持期间已经生效的位置选择，旧请求不能覆盖后续更正。
    if (!isDeepStrictEqual(this.material(input.attachmentId), record))
      throw new OperationError('contentChanged', '附件位置已变化，请重读。');
    this.db
      .update(tables.attachments)
      .set({ value: updated })
      .where(eq(tables.attachments.id, record.value.id))
      .run();
    this.changed();
    const result = await this.materials.status(updated);
    this.check('read');
    this.material(input.attachmentId);
    return result;
  }
  readingRecord(id: string): ReadingRecord {
    this.check('read');
    const row = this.db
      .select()
      .from(tables.readingRecords)
      .where(eq(tables.readingRecords.id, id))
      .get();
    if (!row) throw new OperationError('notFound', '阅读记录不存在。');
    this.material(row.attachmentId);
    return row.value;
  }
  readingRecords(
    input: LibraryInputs['library.readingRecords'],
  ): LibraryOutputs['library.readingRecords'] {
    this.check('read');
    if (!validateLibrary('library.readingRecords', 'params', input))
      throw new OperationError('invalidRequest', '阅读记录查询范围无效。');
    const material = this.material(input.attachmentId);
    if (material.value.materialVersionId !== input.materialVersionId)
      throw new OperationError('contentChanged', '材料版本不同。');
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.readingRecords)
      .where(
        and(
          eq(tables.readingRecords.attachmentId, input.attachmentId),
          eq(tables.readingRecords.materialVersionId, input.materialVersionId),
          eq(tables.readingRecords.deleted, false),
        ),
      )
      .orderBy(asc(tables.readingRecords.id))
      .limit(limit + 1)
      .offset(offset)
      .all();
    const selected = listPage(
      rows.map((row) => row.value),
      offset,
      limit,
    );
    return {
      records: selected.rows,
      ...(selected.nextOffset !== undefined ? { nextOffset: selected.nextOffset } : {}),
    };
  }
  readingHistory(
    input: LibraryInputs['library.readingHistory'],
  ): LibraryOutputs['library.readingHistory'] {
    this.readingRecord(input.recordId);
    if (!validateLibrary('library.readingHistory', 'params', input))
      throw new OperationError('invalidRequest', '阅读历史查询范围无效。');
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.readingHistory)
      .where(eq(tables.readingHistory.recordId, input.recordId))
      .orderBy(desc(tables.readingHistory.seq))
      .limit(limit + 1)
      .offset(offset)
      .all();
    const selected = listPage(
      rows.map((row) => row.value),
      offset,
      limit,
    );
    return {
      records: selected.rows,
      ...(selected.nextOffset !== undefined ? { nextOffset: selected.nextOffset } : {}),
    };
  }
  async saveReadingRecord(
    input: LibraryInputs['library.saveReadingRecord'],
    author: ReadingAuthor = { kind: 'user' },
    signal?: AbortSignal,
  ): Promise<ReadingRecord> {
    this.check('read');
    this.check('write');
    if (
      !validateLibrary('library.saveReadingRecord', 'params', input) ||
      Buffer.byteLength(JSON.stringify(input)) > 65536 ||
      (author.kind === 'agent' && !author.sessionId)
    )
      throw new OperationError('invalidRequest', '阅读记录输入无效或超限。');
    const material = this.material(input.attachmentId);
    if (material.value.materialVersionId !== input.materialVersionId)
      throw new OperationError('contentChanged', '材料版本不同。');
    const existing = this.db
      .select()
      .from(tables.readingRecords)
      .where(eq(tables.readingRecords.id, input.recordId))
      .get();
    if (input.expectedRevision === undefined && existing) {
      if (
        !isDeepStrictEqual(existing.creation, input) ||
        !isDeepStrictEqual(existing.createdBy, author)
      )
        throw new OperationError('contentChanged', '该阅读记录身份已有不同创建输入。');
      return existing.value;
    }
    if (
      (input.kind === 'highlight' &&
        (!input.quote.trim() ||
          !input.location ||
          ('pageIndex' in input.location
            ? !input.location.rects?.length
            : input.location.end <= input.location.start ||
              input.location.end - input.location.start !== input.quote.length))) ||
      (input.kind === 'bookmark' && !input.location) ||
      (input.kind === 'note' && !input.body.trim())
    )
      throw new OperationError('invalidRequest', '阅读记录缺少摘录、位置或说明。');
    const evidenceUnchanged =
      existing &&
      isDeepStrictEqual(existing.value.location, input.location) &&
      existing.value.quote === input.quote;
    if (!evidenceUnchanged) {
      if (input.location && 'kind' in input.location) {
        const location = input.location;
        if (location.end < location.start)
          throw new OperationError('invalidRequest', '文字区间无效。');
        const section = await this.document(
          'library.readDocumentSection',
          {
            attachmentId: input.attachmentId,
            materialVersionId: input.materialVersionId,
            sectionId: location.sectionId,
            offset: location.start,
            limit: Math.max(2, Math.min(32768, location.end - location.start)),
            textOnly: true,
          },
          signal,
          author.kind !== 'agent',
        );
        if (
          location.end > section.length ||
          (input.quote &&
            (input.quote.length !== location.end - location.start ||
              section.text.slice(0, input.quote.length) !== input.quote))
        )
          throw new OperationError('invalidRequest', '摘录或区间与材料正文不同。');
      } else if (input.location) {
        const size = await this.readMaterial<{ width: number; height: number }>(
          input.attachmentId,
          input.materialVersionId,
          { kind: 'geometry', pageIndex: input.location.pageIndex },
          signal,
          author.kind !== 'agent',
        );
        if (
          input.location.rects?.some(
            (rect) =>
              rect.x + rect.width > size.width + 0.01 || rect.y + rect.height > size.height + 0.01,
          )
        )
          throw new OperationError('invalidRequest', '批注区域超出PDF页面。');
      } else await this.materials.read(material, 0, 1, signal);
    }
    signal?.throwIfAborted();
    this.check('read');
    this.check('write');
    return this.db.transaction(() => {
      if (this.material(input.attachmentId).value.materialVersionId !== input.materialVersionId)
        throw new OperationError('contentChanged', '材料版本已变化。');
      const current = this.db
        .select()
        .from(tables.readingRecords)
        .where(eq(tables.readingRecords.id, input.recordId))
        .get();
      if (current) {
        if (input.expectedRevision === undefined) {
          if (
            isDeepStrictEqual(current.creation, input) &&
            isDeepStrictEqual(current.createdBy, author)
          )
            return current.value;
          throw new OperationError('contentChanged', '该阅读记录身份已使用。');
        }
        if (
          current.value.deleted ||
          current.value.revision !== input.expectedRevision ||
          current.value.attachmentId !== input.attachmentId ||
          current.value.materialVersionId !== input.materialVersionId ||
          current.value.kind !== input.kind
        )
          throw new OperationError('contentChanged', '阅读记录已变化，请重读。');
      } else if (input.expectedRevision !== undefined) {
        throw new OperationError('notFound', '阅读记录不存在。');
      }
      const now = timestamp();
      const record: ReadingRecord = {
        id: input.recordId,
        sourceId: current
          ? current.value.sourceId
          : this.material(input.attachmentId).value.sourceId,
        attachmentId: input.attachmentId,
        materialVersionId: input.materialVersionId,
        kind: input.kind,
        ...(input.location ? { location: input.location } : {}),
        quote: input.quote,
        body: input.body,
        createdBy: current?.value.createdBy ?? author,
        updatedBy: author,
        createdAt: current?.value.createdAt ?? now,
        updatedAt: now,
        revision: (current?.value.revision ?? 0) + 1,
        deleted: false,
      };
      if (current) {
        this.db
          .insert(tables.readingHistory)
          .values({ recordId: record.id, value: current.value })
          .run();
        this.db
          .update(tables.readingRecords)
          .set({ value: record })
          .where(eq(tables.readingRecords.id, record.id))
          .run();
      } else {
        this.db
          .insert(tables.readingRecords)
          .values({
            id: record.id,
            attachmentId: record.attachmentId,
            materialVersionId: record.materialVersionId,
            deleted: false,
            value: record,
            creation: input,
            createdBy: author,
          })
          .run();
      }
      this.changed();
      return record;
    });
  }
  removeReadingRecord(
    input: LibraryInputs['library.removeReadingRecord'],
    author: ReadingAuthor = { kind: 'user' },
  ): ReadingRecord {
    this.check('read');
    this.check('write');
    if (!validateLibrary('library.removeReadingRecord', 'params', input))
      throw new OperationError('invalidRequest', '阅读记录移除输入无效。');
    return this.db.transaction(() => {
      const before = this.readingRecord(input.recordId);
      if (before.deleted || before.revision !== input.expectedRevision)
        throw new OperationError('contentChanged', '阅读记录已变化，请重读。');
      const record = {
        ...before,
        deleted: true,
        revision: before.revision + 1,
        updatedBy: author,
        updatedAt: timestamp(),
      };
      this.db.insert(tables.readingHistory).values({ recordId: before.id, value: before }).run();
      this.db
        .update(tables.readingRecords)
        .set({ deleted: true, value: record })
        .where(eq(tables.readingRecords.id, before.id))
        .run();
      this.changed();
      return record;
    });
  }
  private batchValue(id: string): LibraryBatch {
    const row = this.db.select().from(tables.batches).where(eq(tables.batches.id, id)).get();
    if (!row) throw new OperationError('notFound', '摄取批次不存在。');
    return row.value;
  }
  batch(input: LibraryInputs['library.batch']): LibraryOutputs['library.batch'] {
    this.check('read');
    const batch = this.batchValue(input.batchId),
      offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.entries)
      .where(eq(tables.entries.batchId, batch.id))
      .orderBy(asc(tables.entries.position))
      .limit(limit + 1)
      .offset(offset)
      .all();
    return {
      batch,
      entries: rows.slice(0, limit).map((row) => ({
        ...row.value,
        ...(batch.kind === 'files' &&
        row.input &&
        typeof row.input === 'object' &&
        'path' in row.input
          ? { candidate: { filename: basename((row.input as FileItem).path) } }
          : {}),
        ...(batch.kind === 'metadata' &&
        (!row.value.sourceId ||
          this.trashStore.record({ kind: 'source', id: row.value.sourceId })?.state !== 'purged') &&
        row.input &&
        typeof row.input === 'object' &&
        !Array.isArray(row.input)
          ? { candidate: row.input as Record<string, unknown> }
          : {}),
      })),
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  batches(input: LibraryInputs['library.batches']): LibraryOutputs['library.batches'] {
    this.check('read');
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.batches)
      .orderBy(
        desc(sql`json_extract(${tables.batches.value}, '$.createdAt')`),
        desc(tables.batches.id),
      )
      .limit(limit + 1)
      .offset(offset)
      .all();
    return {
      batches: rows.slice(0, limit).map((r) => r.value),
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  resume(id: string, authorize?: () => void): LibraryBatch {
    authorize?.();
    this.check('write');
    const value = this.batchValue(id);
    if (value.state !== 'completed' && !this.active.has(id)) {
      if (authorize) this.batchAuthorization.set(id, authorize);
      this.schedule(id);
    }
    return this.batchValue(id);
  }
  private schedule(id: string): void {
    if (this.active.has(id) || this.stopping) return;
    const done = Promise.resolve()
      .then(() => this.process(id))
      .catch((error) => {
        this.setBatch({ ...this.batchValue(id), state: 'interrupted', error: failure(error) });
      })
      .finally(() => {
        this.active.delete(id);
        this.batchAuthorization.delete(id);
      });
    this.active.set(id, done);
  }
  private setBatch(value: LibraryBatch): void {
    this.db.update(tables.batches).set({ value }).where(eq(tables.batches.id, value.id)).run();
    this.changed();
  }
  private async process(id: string): Promise<void> {
    const request = this.db
      .select()
      .from(tables.batches)
      .where(eq(tables.batches.id, id))
      .get()?.request;
    if (!request) return;
    // The RIS reader generates IDs too; only one explicit ID in the same record is a key candidate.
    const risRecords =
      request.kind === 'metadata' && request.input.format === 'ris'
        ? request.input.json.split(/^ER[ \t]+-[^\r\n]*$/m).filter((record) => record.trim())
        : undefined;
    const explicitRisKeys =
      risRecords?.length === this.batchValue(id).total
        ? risRecords.map((record) => {
            const ids = Array.from(record.matchAll(/^ID[ \t]+-[ \t]*(.*?)[ \t]*\r?$/gm));
            return ids.length === 1 ? ids[0]?.[1] : undefined;
          })
        : risRecords
          ? []
          : undefined;
    const { error: _error, ...starting } = this.batchValue(id);
    this.setBatch({ ...starting, state: 'running' });
    for (;;) {
      this.batchAuthorization.get(id)?.();
      this.check('write');
      const row = this.db
        .select()
        .from(tables.entries)
        .where(
          and(
            eq(tables.entries.batchId, id),
            sql`json_extract(${tables.entries.value}, '$.state')='pending'`,
          ),
        )
        .orderBy(tables.entries.position)
        .limit(1)
        .get();
      if (!row) break;
      let prepared: StoredMaterial | undefined;
      let preparationError: unknown;
      if (request.kind === 'files') {
        if ('projectId' in request.input)
          await this.checkProject(request.input.projectId, request.agent ?? true);
        try {
          prepared = await this.prepareMaterial(
            row.input as FileItem,
            request.input,
            request.agent ?? true,
          );
          if ('projectId' in request.input) {
            const current = await this.resolveProjectMaterial(
              request.input.projectId,
              (row.input as FileItem).path,
              request.agent ?? true,
            );
            if (
              prepared.source &&
              (current.fileId !== prepared.source.fileId || current.basis !== prepared.source.basis)
            )
              throw new OperationError('contentChanged', '项目材料在准备后已变化。');
          }
        } catch (error) {
          preparationError = error;
        }
        this.check('write');
        if ('projectId' in request.input)
          await this.checkProject(request.input.projectId, request.agent ?? true);
      }
      this.db.transaction(() => {
        this.batchAuthorization.get(id)?.();
        let result: LibraryEntry;
        try {
          result = this.db.transaction(() => {
            if (preparationError) throw preparationError;
            if (request.kind === 'metadata') {
              const result = this.ingestOne(
                row.input,
                this.batchValue(id),
                request.input.collectionIds ?? [],
              );
              const candidate =
                row.input && typeof row.input === 'object' && 'id' in row.input
                  ? row.input.id
                  : undefined;
              if (
                request.input.format &&
                typeof candidate === 'string' &&
                candidate.trim() &&
                (!explicitRisKeys || explicitRisKeys[row.position] === candidate) &&
                result.sourceId
              ) {
                const source = this.source(result.sourceId);
                const before = this.record({
                  libraryId: this.status().id,
                  sourceId: source.id,
                  limit: 1,
                }).citationKey;
                const receipt = this.commitRecords(
                  {
                    libraryId: this.status().id,
                    requestId: randomUUID(),
                    changes: [
                      {
                        sourceId: source.id,
                        revision: source.revision,
                        key: { value: candidate, intent: 'candidate', pinned: false },
                      },
                    ],
                  },
                  false,
                );
                if (receipt.state !== 'committed')
                  throw new OperationError(
                    'targetAmbiguous',
                    receipt.error?.message ?? '导入引用键无法提交。',
                  );
                if (
                  receipt.results?.[0]?.keyCandidate === 'preserved' &&
                  before?.value !== candidate
                )
                  result.conflicts.push('citationKey');
              }
              return result;
            }
            return this.commitMaterial(
              row.input as FileItem,
              prepared as StoredMaterial,
              request.input,
              this.batchValue(id),
            );
          });
        } catch (error) {
          result = { index: row.position, state: 'failed', conflicts: [], error: failure(error) };
        }
        result = { ...result, index: row.position };
        this.db
          .update(tables.entries)
          .set({ value: result })
          .where(eq(tables.entries.seq, row.seq))
          .run();
        const batch = this.batchValue(id);
        this.setBatch({
          ...batch,
          processed: batch.processed + 1,
          failed: batch.failed + (result.state === 'failed' ? 1 : 0),
        });
      });
      if (
        prepared?.value.storage === 'managed' &&
        !this.db
          .select({ id: tables.attachments.id })
          .from(tables.attachments)
          .where(eq(tables.attachments.id, prepared.value.id))
          .get()
      ) {
        await this.materials.discard(prepared.value.id);
      }
      await yieldTask();
    }
    this.setBatch({ ...this.batchValue(id), state: 'completed' });
  }
  private async resolveProjectMaterial(
    projectId: string,
    path: string,
    agent: boolean,
  ): Promise<ProjectMaterial> {
    const files = await this.checkProject(projectId, agent);
    const result = await files['project.material']({ projectId, path, agent });
    await this.checkProject(projectId, agent);
    return result;
  }
  private async checkProject(projectId: string, agent: boolean) {
    if (!this.projectFiles) throw new OperationError('permissionDenied', '项目文件访问未配置。');
    await this.projectFiles['project.checkRead']({ projectId, agent });
    return this.projectFiles;
  }
  private async prepareMaterial(
    item: FileItem,
    input: LibraryInputs['library.importFiles'] | LibraryInputs['library.importProjectFiles'],
    agent: boolean,
  ): Promise<StoredMaterial> {
    const source =
      'projectId' in input
        ? await this.resolveProjectMaterial(input.projectId, item.path, agent)
        : undefined;
    const path = source?.nativePath ?? item.path;
    const storage = input.storage ?? 'managed';
    const content = await this.materials.capture(item.id, path, storage, source?.basis);
    return {
      ...content,
      ...(source ? { source } : {}),
      value: {
        id: item.id,
        sourceId: item.sourceId,
        materialVersionId: item.materialVersionId,
        name: basename(path),
        originalName: basename(path),
        metadataRevision: 1,
        collectionIds: item.sourceId === null ? (input.collectionIds ?? []) : [],
        tags: [],
        purpose: input.purpose.trim(),
        storage,
        byteLength: content.byteLength,
        createdAt: timestamp(),
      },
    };
  }
  private commitMaterial(
    item: FileItem,
    record: StoredMaterial,
    input: LibraryInputs['library.importFiles'] | LibraryInputs['library.importProjectFiles'],
    batch: LibraryBatch,
  ): LibraryEntry {
    this.validateCollections(input.collectionIds ?? []);
    if (item.sourceId !== null) this.trashStore.assertActive({ kind: 'source', id: item.sourceId });
    if (input.sourceId) this.source(input.sourceId);
    else if (
      item.sourceId !== null &&
      !this.db.select().from(tables.sources).where(eq(tables.sources.id, item.sourceId)).get()
    ) {
      this.ingestOne({ title: record.value.name }, batch, input.collectionIds ?? [], item.sourceId);
    }
    const existing =
      item.sourceId === null
        ? undefined
        : this.db
            .select()
            .from(tables.attachments)
            .where(
              and(
                eq(tables.attachments.sourceId, item.sourceId),
                eq(tables.attachments.purpose, record.value.purpose),
                eq(tables.attachments.storage, record.value.storage),
                eq(tables.attachments.hash, record.hash),
                eq(tables.attachments.active, true),
              ),
            )
            .get();
    if (existing)
      return {
        index: 0,
        state: 'reused',
        ...(item.sourceId ? { sourceId: item.sourceId } : {}),
        attachmentId: existing.id,
        conflicts: [],
      };
    this.db
      .insert(tables.attachments)
      .values({
        id: record.value.id,
        sourceId: item.sourceId,
        purpose: record.value.purpose,
        storage: record.value.storage,
        hash: record.hash,
        value: record,
      })
      .run();
    return {
      index: 0,
      state: 'created',
      ...(item.sourceId ? { sourceId: item.sourceId } : {}),
      attachmentId: item.id,
      conflicts: [],
    };
  }
  private ingestOne(
    input: unknown,
    batch: LibraryBatch,
    collectionIds: string[],
    sourceId?: string,
  ): LibraryEntry {
    const metadata = this.validateMetadata(input);
    this.validateCollections(collectionIds);
    const doi = doiOf(metadata);
    const existing =
      doi && batch.version !== 'unspecified'
        ? this.db
            .select()
            .from(tables.sources)
            .where(
              and(
                eq(tables.sources.doi, doi),
                eq(tables.sources.version, batch.version),
                eq(tables.sources.active, true),
              ),
            )
            .get()?.value
        : undefined;
    const conflicts: string[] = [];
    if (existing) {
      let merged = { ...existing.metadata };
      for (const [key, value] of Object.entries(metadata)) {
        const before = existing.metadata[key];
        if (
          before === undefined ||
          before === null ||
          before === '' ||
          (Array.isArray(before) && !before.length)
        )
          merged = { ...merged, [key]: value };
        else if (!isDeepStrictEqual(before, value)) conflicts.push(key);
      }
      const origins = [...new Set([...existing.origins, batch.origin])];
      if (origins.length > 100)
        throw new OperationError('resourceLimit', '来源过多，请在现有记录核查。');
      const value: LibrarySource = {
        ...existing,
        metadata: merged,
        collectionIds: [...new Set([...existing.collectionIds, ...collectionIds])],
        origins,
        revision: existing.revision + 1,
        updatedAt: timestamp(),
      };
      this.remember(existing);
      this.writeSource(value);
      return { index: 0, state: 'reused', sourceId: value.id, conflicts };
    }
    const source: LibrarySource = {
      id: sourceId ?? randomUUID(),
      metadata: { ...metadata },
      metadataOrigin: batch.kind === 'files' ? 'filename' : 'provided',
      version: batch.version,
      revision: 1,
      tags: [],
      collectionIds,
      relatedIds: [],
      origins: [batch.origin],
      createdAt: timestamp(),
      updatedAt: timestamp(),
      attachmentState: 'unavailable',
      analysisState: 'notGenerated',
    };
    this.writeSource(source);
    return { index: 0, state: 'created', sourceId: source.id, conflicts };
  }
  async changeTrash(
    input: LibraryInputs['library.changeTrash'],
    actor: CallContext['principal'],
    signal?: AbortSignal,
  ) {
    return this.trashStore.change(input, actor, signal);
  }
  trash(input: LibraryInputs['library.trash']) {
    return this.trashStore.list(input);
  }
  trashHistory(input: LibraryInputs['library.trashHistory']) {
    return this.trashStore.history(input);
  }
  trashResult(input: LibraryInputs['library.trashResult']) {
    return this.trashStore.result(input);
  }
  notes(input: LibraryInputs['library.notes']) {
    return this.noteStore.list(input);
  }
  analyses(input: LibraryInputs['library.analyses']) {
    return this.analysisStore.list(input);
  }
  analysis(input: LibraryInputs['library.analysis']) {
    return this.analysisStore.describe(input);
  }
  checkAnalysis(input: LibraryInputs['library.readAnalysis'], basis?: string): void {
    this.analysisStore.check(input, basis);
  }
  readAnalysis(input: LibraryInputs['library.readAnalysis']) {
    return this.analysisStore.read(input);
  }
  analysisReceipt(input: LibraryInputs['library.analysisReceipt']) {
    return this.analysisStore.receipt(input);
  }
  acceptAnalysis(
    input: import('@scholoom/protocol/library').AcceptAnalysis,
    actor: CallContext['principal'],
    authorize: () => void,
    signal?: AbortSignal,
  ) {
    return this.analysisStore.accept(input, actor, authorize, signal);
  }
  note(input: LibraryInputs['library.note']) {
    return this.noteStore.read(input);
  }
  createNote(
    input: LibraryInputs['library.createNote'],
    actor: CallContext['principal'],
    signal?: AbortSignal,
    authorize?: () => void,
  ) {
    return this.noteStore.create(input, actor, signal, authorize);
  }
  saveNote(
    input: LibraryInputs['library.saveNote'],
    actor: CallContext['principal'],
    signal?: AbortSignal,
    authorize?: () => void,
  ) {
    return this.noteStore.save(input, actor, signal, authorize);
  }
  backups(): Promise<LibraryBackup[]> {
    this.check('read');
    return (async () => {
      const directory = join(this.directory, 'backups');
      await privateDirectory(directory);
      const names = (await readdir(directory))
        .filter((name) => /^\d+-[\da-f-]+$/.test(name))
        .sort()
        .reverse()
        .slice(0, 10);
      return Promise.all(
        names.map(
          async (name) =>
            JSON.parse(
              await readFile(join(directory, name, 'manifest.json'), 'utf8'),
            ) as LibraryBackup,
        ),
      );
    })();
  }
  backup(): Promise<LibraryBackup> {
    this.check('read');
    return this.makeBackup();
  }
  async autoBackup(): Promise<void> {
    if (!this.stopping && this.status().autoBackup && this.dirty) await this.makeBackup();
  }
  private makeBackup(): Promise<LibraryBackup> {
    if (this.backingUp) return this.backingUp;
    const revision = this.status().revision;
    const collectionReceiptsRevision = this.meta('collectionReceiptsRevision') ?? '0';
    const run = (async () => {
      const exclusions: NonNullable<LibraryBackup['exclusions']> = [];
      const value: LibraryBackup = {
        id: `${Date.now()}-${randomUUID()}`,
        createdAt: timestamp(),
        scope: 'catalog-and-managed-files',
        exclusions,
      };
      const root = join(this.directory, 'backups');
      await privateDirectory(root);
      const temporary = join(root, `.${value.id}`);
      await privateDirectory(temporary);
      await this.database?.backup(join(temporary, 'library.sqlite'));
      const indexSnapshot = new Database(join(temporary, 'library.sqlite'));
      try {
        LibraryFulltext.clearSnapshot(indexSnapshot);
      } finally {
        indexSnapshot.close();
      }
      const snapshot = new Database(join(temporary, 'library.sqlite'), { readonly: true });
      const files = new MaterialFiles(temporary);
      try {
        await files.initialize();
        const analysisDirectory = join(temporary, 'analyses');
        await privateDirectory(analysisDirectory);
        let afterAnalysisFile = '';
        for (;;) {
          const versions = snapshot
            .prepare(
              'SELECT file,analysisId,requestId,digest FROM analysis_files WHERE file > ? ORDER BY file LIMIT 100',
            )
            .all(afterAnalysisFile) as (typeof tables.analysisFiles.$inferSelect)[];
          if (!versions.length) break;
          for (const version of versions) {
            afterAnalysisFile = version.file;
            try {
              const bytes = await LibraryAnalyses.bytes(this.analysisStore.directory, version);
              const pinned = await contentDirectory(analysisDirectory, version.analysisId, true);
              if (!pinned) throw new OperationError('unavailable', '备份正文目录缺失。');
              await atomicPrivateFile(
                join(analysisDirectory, version.analysisId),
                version.file,
                bytes,
                pinned.identity,
              );
              await pinned.verify();
            } catch (error) {
              exclusions.push({
                analysisId: version.analysisId,
                file: version.file,
                reason: failure(error).code,
              });
            }
          }
          await yieldTask();
        }
        const notesDirectory = join(temporary, 'notes');
        await privateDirectory(notesDirectory);
        let afterFile = '';
        for (;;) {
          const versions = snapshot
            .prepare(
              'SELECT file,noteId,digest FROM note_versions WHERE file > ? ORDER BY file LIMIT 100',
            )
            .all(afterFile) as { file: string; noteId: string; digest: string }[];
          if (!versions.length) break;
          for (const version of versions) {
            afterFile = version.file;
            try {
              const bytes = await LibraryNotes.bytes(this.noteStore.directory, version);
              const pinned = await contentDirectory(notesDirectory, version.noteId, true);
              if (!pinned) throw new OperationError('unavailable', '备份正文目录缺失。');
              await atomicPrivateFile(
                join(notesDirectory, version.noteId),
                version.file,
                bytes,
                pinned.identity,
              );
              await pinned.verify();
            } catch (error) {
              exclusions.push({
                noteId: version.noteId,
                file: version.file,
                reason: failure(error).code,
              });
            }
          }
          await yieldTask();
        }
        let after = '';
        for (;;) {
          const rows = snapshot
            .prepare('SELECT id,value FROM attachments WHERE id > ? ORDER BY id LIMIT 100')
            .all(after) as { id: string; value: string }[];
          if (!rows.length) break;
          for (const row of rows) {
            after = row.id;
            const record = this.localMaterial(JSON.parse(row.value) as StoredMaterial);
            if (record.value.storage === 'linked') {
              exclusions.push({ attachmentId: row.id, reason: 'externalDependency' });
              continue;
            }
            try {
              const content = await files.capture(row.id, record.path, 'managed');
              if (content.hash !== record.hash) {
                await files.discard(row.id);
                throw new OperationError('contentChanged', '托管材料版本已变化。');
              }
            } catch (error) {
              exclusions.push({ attachmentId: row.id, reason: failure(error).code });
            }
          }
          await yieldTask();
        }
      } finally {
        snapshot.close();
      }
      await atomicPrivateFile(temporary, 'manifest.json', JSON.stringify(value));
      await rename(temporary, join(root, value.id));
      this.putMeta('lastBackupRevision', String(revision));
      this.putMeta('lastBackupCollectionReceiptsRevision', collectionReceiptsRevision);
      if (
        this.status().revision === revision &&
        (this.meta('collectionReceiptsRevision') ?? '0') === collectionReceiptsRevision
      )
        this.dirty = false;
      const old = (await readdir(root))
        .filter((name) => /^\d+-[\da-f-]+$/.test(name))
        .sort()
        .reverse()
        .slice(10);
      for (const name of old) await rm(join(root, name), { recursive: true });
      return value;
    })();
    this.backingUp = run;
    void run
      .finally(() => {
        this.backingUp = undefined;
      })
      .catch(() => {});
    return run;
  }
  async restore(id: string, destination: string): Promise<{ directory: string }> {
    this.check('read');
    const backup = (await this.backups()).find((b) => b.id === id);
    if (!backup) throw new OperationError('notFound', '库备份不存在。');
    const resolved = resolve(destination);
    const target = join(await realpath(dirname(resolved)), basename(resolved));
    const profile = await realpath(this.profile);
    if (within(profile, target) || within(target, profile))
      throw new OperationError('permissionDenied', '恢复需新的独立配置目录。');
    this.check('read');
    await mkdir(target, { mode: 0o700 });
    await privateDirectory(join(target, 'library'));
    await copyFile(
      join(this.directory, 'backups', id, 'library.sqlite'),
      join(target, 'library', 'library.sqlite'),
    );
    const copy = new LiteratureCatalog(target, () => {});
    try {
      await copy.initialize();
      if (copy.database) LibraryFulltext.clearSnapshot(copy.database);
      copy.putMeta('identity', randomUUID());
      copy.grant({ read: true, write: false, send: false, autoBackup: true });
      copy.putMeta('restored-backup', JSON.stringify(backup));
      let afterAnalysisFile = '';
      for (;;) {
        const versions = copy.db
          .select()
          .from(tables.analysisFiles)
          .where(sql`${tables.analysisFiles.file} > ${afterAnalysisFile}`)
          .orderBy(tables.analysisFiles.file)
          .limit(100)
          .all();
        if (!versions.length) break;
        for (const version of versions) {
          afterAnalysisFile = version.file;
          this.check('read');
          if (
            backup.exclusions?.some((entry) => 'analysisId' in entry && entry.file === version.file)
          )
            continue;
          const bytes = await LibraryAnalyses.bytes(
            join(this.directory, 'backups', id, 'analyses'),
            version,
          );
          this.check('read');
          const pinned = await contentDirectory(
            copy.analysisStore.directory,
            version.analysisId,
            true,
          );
          if (!pinned) throw new OperationError('unavailable', '恢复正文目录缺失。');
          await atomicPrivateFile(
            join(copy.analysisStore.directory, version.analysisId),
            version.file,
            bytes,
            pinned.identity,
          );
          await pinned.verify();
        }
      }
      let afterFile = '';
      for (;;) {
        const versions = copy.db
          .select()
          .from(tables.noteVersions)
          .where(sql`${tables.noteVersions.file} > ${afterFile}`)
          .orderBy(tables.noteVersions.file)
          .limit(100)
          .all();
        if (!versions.length) break;
        for (const version of versions) {
          afterFile = version.file;
          this.check('read');
          if (backup.exclusions?.some((entry) => 'noteId' in entry && entry.file === version.file))
            continue;
          const bytes = await LibraryNotes.bytes(
            join(this.directory, 'backups', id, 'notes'),
            version,
          );
          const pinned = await contentDirectory(copy.noteStore.directory, version.noteId, true);
          if (!pinned) throw new OperationError('unavailable', '恢复正文目录缺失。');
          await atomicPrivateFile(
            join(copy.noteStore.directory, version.noteId),
            version.file,
            bytes,
            pinned.identity,
          );
          await pinned.verify();
        }
      }
      const files = new MaterialFiles(join(this.directory, 'backups', id));
      let after = '';
      for (;;) {
        const rows = copy.db
          .select()
          .from(tables.attachments)
          .where(sql`${tables.attachments.id} > ${after}`)
          .orderBy(tables.attachments.id)
          .limit(100)
          .all();
        if (!rows.length) break;
        for (const row of rows) {
          after = row.id;
          this.check('read');
          if (row.value.value.storage !== 'managed') continue;
          let content = { ...row.value, path: join(copy.materials.directory, row.id) };
          if (
            backup.scope === 'catalog-and-managed-files' &&
            !backup.exclusions?.some(
              (entry) => 'attachmentId' in entry && entry.attachmentId === row.id,
            )
          ) {
            const restored = await copy.materials.capture(
              row.id,
              join(files.directory, row.id),
              'managed',
            );
            if (restored.hash !== row.value.hash)
              throw new OperationError('contentChanged', '备份材料版本不匹配，副本保留供核查。');
            content = { ...row.value, ...restored };
          }
          copy.db
            .update(tables.attachments)
            .set({ value: content })
            .where(eq(tables.attachments.id, row.id))
            .run();
        }
      }
    } finally {
      await copy.close();
    }
    return { directory: target };
  }
  async close(): Promise<void> {
    this.stopping = true;
    await this.fulltext.close();
    await this.trashStore.close();
    await this.noteStore.close();
    await this.analysisStore.close();
    await this.reading.close();
    if (this.timer) clearInterval(this.timer);
    await Promise.allSettled([...this.active.values()]);
    await this.backingUp?.catch(() => {});
    this.database?.close();
    this.database = undefined;
    this.store = undefined;
  }
}
