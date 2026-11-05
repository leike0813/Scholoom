import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { atomicPrivateFile, failure, privateDirectory } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type AcceptAnalysis,
  type AnalysisReceipt,
  type AnalysisSourceStatus,
  type AnalysisSummary,
  analysisJsonRoles,
  analysisLimits,
  analysisRoles,
  type LibraryAnalysis,
  type LibraryInputs,
  type LibraryOutputs,
  validateAnalysis,
} from '@scholoom/protocol/library';
import { and, asc, eq, sql } from 'drizzle-orm';
import { contentBytes, contentDigest, contentDirectory, discardContent } from './content-files.js';
import { type LibraryStore, requestFingerprint } from './record-receipts.js';
import * as tables from './schema.js';

type Store = {
  directory: string;
  database(): LibraryStore;
  access(libraryId: string, write?: boolean): void;
  active(kind: 'source' | 'analysis', id: string): void;
  lifecycle(sourceId: string, analysisId: string): string;
  trashRevision(analysisId: string, contentRevision: number): number;
  source(id: string): void;
  original(input: AcceptAnalysis): Promise<() => void>;
  sourceStatus(provenance: LibraryAnalysis['provenance']): Promise<AnalysisSourceStatus>;
  changed(): void;
};
type File = typeof tables.analysisFiles.$inferSelect;
type Scope = LibraryInputs['library.analysis'];

/** Owns complete publication, history and stable request outcomes, independent of project files. */
export class LibraryAnalyses {
  readonly directory: string;
  private stopping = false;
  private readonly pending = new Map<
    string,
    { analysisId: string; run: Promise<AnalysisReceipt> }
  >();
  constructor(private readonly store: Store) {
    this.directory = join(store.directory, 'analyses');
  }
  private get db() {
    return this.store.database();
  }
  initialize() {
    return privateDirectory(this.directory);
  }
  async close() {
    this.stopping = true;
    await Promise.allSettled([...this.pending.values()].map((p) => p.run));
  }
  private validate(
    method: Parameters<typeof validateAnalysis>[0],
    input: { libraryId: string },
    write = false,
  ) {
    this.store.access(input.libraryId, write);
    if (!validateAnalysis(method, 'params', input))
      throw new OperationError('invalidRequest', '分析请求不符合契约。');
  }
  private row(input: Scope) {
    this.store.access(input.libraryId);
    this.store.active('analysis', input.analysisId);
    const row = this.db
      .select()
      .from(tables.analyses)
      .where(eq(tables.analyses.id, input.analysisId))
      .get();
    if (!row?.value) throw new OperationError('notFound', '库分析成果尚未提交或不存在。');
    this.store.source(row.sourceId);
    return row;
  }
  private version(input: Scope): LibraryAnalysis {
    const row = this.row(input),
      revision = input.revision ?? row.value!.revision;
    const version = this.db
      .select()
      .from(tables.analysisVersions)
      .where(
        and(
          eq(tables.analysisVersions.analysisId, row.id),
          eq(tables.analysisVersions.revision, revision),
        ),
      )
      .get();
    if (!version) throw new OperationError('notFound', '分析修订不存在。');
    return version.value;
  }
  list(input: LibraryInputs['library.analyses']): LibraryOutputs['library.analyses'] {
    this.validate('library.analyses', input);
    if (input.sourceId) this.store.source(input.sourceId);
    const offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .select()
      .from(tables.analyses)
      .where(
        and(
          eq(tables.analyses.active, true),
          input.sourceId ? eq(tables.analyses.sourceId, input.sourceId) : undefined,
          sql`${tables.analyses.value} IS NOT NULL`,
          sql`EXISTS (SELECT 1 FROM sources WHERE sources.id = ${tables.analyses.sourceId} AND sources.active = 1)`,
        ),
      )
      .orderBy(asc(tables.analyses.id))
      .limit(limit + 1)
      .offset(offset)
      .all();
    const analyses: AnalysisSummary[] = [];
    let bytes = 0;
    for (const row of rows.slice(0, limit)) {
      if (!row.value) continue;
      const size = Buffer.byteLength(JSON.stringify(row.value));
      if (bytes + size > analysisLimits.pageBytes) break;
      analyses.push(row.value);
      bytes += size;
    }
    return {
      analyses,
      ...(rows.length > analyses.length ? { nextOffset: offset + analyses.length } : {}),
    };
  }
  check(input: LibraryInputs['library.readAnalysis'], basis?: string): void {
    this.validate('library.readAnalysis', input);
    const manifest = this.version(input).contents.find((item) => item.role === input.role);
    if (!manifest) throw new OperationError('notFound', '此分析修订没有该角色。');
    if (basis !== undefined && manifest.basis !== basis)
      throw new OperationError('contentChanged', '分析角色的原版本依据已变化。');
  }
  async describe(input: Scope): Promise<LibraryOutputs['library.analysis']> {
    this.validate('library.analysis', input);
    const analysis = this.version(input);
    const trashRevision = this.store.trashRevision(input.analysisId, analysis.revision);
    const sourceStatus = await this.store.sourceStatus(analysis.provenance);
    this.row(input);
    return {
      analysis,
      sourceStatus,
      trashRevision,
    };
  }
  static bytes(directory: string, version: File) {
    return contentBytes(
      directory,
      { ...version, ownerId: version.analysisId },
      analysisLimits.contentBytes,
    );
  }
  async read(
    input: LibraryInputs['library.readAnalysis'],
  ): Promise<LibraryOutputs['library.readAnalysis']> {
    this.validate('library.readAnalysis', input);
    const value = this.version(input),
      manifest = value.contents.find((c) => c.role === input.role);
    if (!manifest) throw new OperationError('notFound', '此分析修订没有该角色。');
    const file = this.db
      .select()
      .from(tables.analysisFiles)
      .where(
        and(
          eq(tables.analysisFiles.file, manifest.basis),
          eq(tables.analysisFiles.analysisId, input.analysisId),
        ),
      )
      .get();
    if (!file) throw new OperationError('unavailable', '分析正文登记缺失。');
    let content: string;
    try {
      content = new TextDecoder('utf8', { fatal: true }).decode(
        await LibraryAnalyses.bytes(this.directory, file),
      );
    } catch (error) {
      if (error instanceof OperationError) throw error;
      throw new OperationError('unavailable', '分析正文缺失或读取失败，请核查库文件。');
    }
    this.version(input);
    const offset = input.offset ?? 0;
    let end = Math.min(content.length, offset + (input.limit ?? 65536));
    let text = content.slice(offset, end);
    while (Buffer.byteLength(text) > analysisLimits.readBytes) {
      end--;
      text = content.slice(offset, end);
    }
    return {
      libraryId: input.libraryId,
      analysisId: input.analysisId,
      revision: value.revision,
      role: input.role,
      basis: manifest.basis,
      text,
      offset,
      length: text.length,
      size: content.length,
      ...(end < content.length ? { nextOffset: end } : {}),
    };
  }
  receipt(
    input: LibraryInputs['library.analysisReceipt'],
  ): LibraryOutputs['library.analysisReceipt'] {
    this.validate('library.analysisReceipt', input);
    const row = this.request(input.requestId);
    return row?.libraryId === input.libraryId ? row.value : { ...input, state: 'notFound' };
  }
  private request(requestId: string) {
    return this.db
      .select()
      .from(tables.analysisRequests)
      .where(eq(tables.analysisRequests.requestId, requestId))
      .get();
  }
  private outcome(requestId: string, value: AnalysisReceipt) {
    this.db
      .update(tables.analysisRequests)
      .set({ value })
      .where(eq(tables.analysisRequests.requestId, requestId))
      .run();
  }
  private checkTarget(input: AcceptAnalysis) {
    this.store.access(input.libraryId, true);
    this.store.active('analysis', input.analysisId);
    this.store.source(input.sourceId);
    const row = this.db
      .select()
      .from(tables.analyses)
      .where(eq(tables.analyses.id, input.analysisId))
      .get();
    if ((row?.value?.revision ?? 0) !== input.expectedRevision)
      throw new OperationError('contentChanged', '分析修订已变化。');
    if (
      row &&
      (row.sourceId !== input.sourceId ||
        (row.value &&
          (!isDeepStrictEqual(row.value.purpose, input.purpose) ||
            !isDeepStrictEqual(row.value.method, input.method))))
    )
      throw new OperationError('invalidRequest', '分析身份的题录、用途和方法不可改变。');
    return row?.value ?? undefined;
  }
  accept(
    input: AcceptAnalysis,
    actor: CallContext['principal'],
    authorize: () => void,
    signal?: AbortSignal,
  ): Promise<AnalysisReceipt> {
    if (this.stopping) throw new OperationError('shuttingDown', '库正在关闭。');
    // Freeze all caller-owned objects before the first asynchronous operation.
    input = structuredClone(input);
    actor = { ...actor };
    this.validate('library.acceptAnalysis', input, true);
    authorize();
    signal?.throwIfAborted();
    const required = input.mode === 'full' ? analysisRoles : ['score', 'process'];
    if (
      input.contents.length !== required.length ||
      new Set(input.contents.map((c) => c.role)).size !== required.length ||
      required.some((role) => !input.contents.some((c) => c.role === role))
    )
      throw new OperationError('invalidRequest', '分析角色缺项、重复或与模式不符。');
    let bytes = 0;
    for (const content of input.contents) {
      const size = Buffer.byteLength(content.text);
      bytes += size;
      if (
        size > analysisLimits.contentBytes ||
        content.text.includes('\0') ||
        Buffer.from(content.text).toString('utf8') !== content.text
      )
        throw new OperationError('tooLarge', '分析正文超过容量或不是有效文本。');
      if (analysisJsonRoles.includes(content.role)) {
        try {
          JSON.parse(content.text);
        } catch {
          throw new OperationError('invalidRequest', '分析JSON正文无效。');
        }
      }
    }
    const { contents: _contents, ...metadata } = input;
    if (
      bytes > analysisLimits.totalBytes ||
      Buffer.byteLength(JSON.stringify(metadata)) > analysisLimits.metadataBytes
    )
      throw new OperationError('tooLarge', '分析内容或元数据超过容量。');
    if (
      input.provenance.libraryId !== input.libraryId ||
      input.provenance.sourceId !== input.sourceId ||
      !input.provenance.contentReads.some(
        (r) =>
          isDeepStrictEqual(r.resource.ref, input.provenance.original.ref) &&
          r.resource.basis === input.provenance.original.basis,
      )
    )
      throw new OperationError('invalidRequest', '分析缺少原库原文读取证明。');
    const fingerprint = requestFingerprint({ input, actor }),
      previous = this.request(input.requestId);
    if (previous) {
      if (previous.libraryId !== input.libraryId)
        throw new OperationError('instanceMismatch', '请求属于备份来源库。');
      if (previous.fingerprint !== fingerprint)
        throw new OperationError('invalidRequest', '请求身份已冻结其他输入。');
      const pending = this.pending.get(input.requestId);
      return (pending ? pending.run : Promise.resolve(previous.value)).then((value) => {
        authorize();
        this.store.access(input.libraryId, true);
        return value;
      });
    }
    const receipt: AnalysisReceipt = {
      libraryId: input.libraryId,
      requestId: input.requestId,
      analysisId: input.analysisId,
      state: 'prepared',
      candidateId: randomUUID(),
      contents: [],
    };
    this.db
      .insert(tables.analysisRequests)
      .values({
        requestId: input.requestId,
        libraryId: input.libraryId,
        analysisId: input.analysisId,
        sourceId: input.sourceId,
        fingerprint,
        value: receipt,
      })
      .run();
    const run = this.publish(input, actor, authorize, receipt, signal);
    this.pending.set(input.requestId, { analysisId: input.analysisId, run });
    void run.finally(() => this.pending.delete(input.requestId)).catch(() => {});
    return run;
  }
  private async publish(
    input: AcceptAnalysis,
    actor: CallContext['principal'],
    authorize: () => void,
    receipt: AnalysisReceipt,
    signal?: AbortSignal,
  ): Promise<AnalysisReceipt> {
    try {
      const before = this.checkTarget(input),
        lifecycle = this.store.lifecycle(input.sourceId, input.analysisId);
      // The object owns its source before any candidate exists; rejected requests cannot claim it.
      this.db
        .insert(tables.analyses)
        .values({ id: input.analysisId, sourceId: input.sourceId, value: null })
        .onConflictDoNothing()
        .run();
      const check = () => {
        signal?.throwIfAborted();
        authorize();
        this.checkTarget(input);
        if (lifecycle !== this.store.lifecycle(input.sourceId, input.analysisId))
          throw new OperationError('contentChanged', '分析或父题录生命周期已经变化。');
      };
      const original = await this.store.original(input);
      check();
      original();
      const directory = join(this.directory, input.analysisId);
      const pinned = await contentDirectory(this.directory, input.analysisId, true);
      if (!pinned) throw new OperationError('unavailable', '分析正文目录缺失。');
      check();
      const contents: LibraryAnalysis['contents'] = [];
      for (const content of input.contents) {
        check();
        const format = analysisJsonRoles.includes(content.role) ? 'json' : 'markdown';
        const file = `${randomUUID()}.${format === 'json' ? 'json' : 'md'}`;
        // Register before I/O, so a failed or interrupted candidate remains diagnosable and purgeable.
        this.db
          .insert(tables.analysisFiles)
          .values({
            file,
            analysisId: input.analysisId,
            requestId: input.requestId,
            digest: contentDigest(Buffer.from(content.text)),
          })
          .run();
        contents.push({
          role: content.role,
          format,
          basis: file,
          byteLength: Buffer.byteLength(content.text),
          length: content.text.length,
        });
        receipt = { ...receipt, contents: [...contents] };
        this.outcome(input.requestId, receipt);
        await atomicPrivateFile(directory, file, content.text, pinned.identity);
        await pinned.verify();
        check();
      }
      const verify = await this.store.original(input);
      check();
      verify();
      await pinned.verify();
      check();
      verify();
      const now = new Date().toISOString(),
        revision = input.expectedRevision + 1;
      if (!Number.isSafeInteger(revision))
        throw new OperationError('resourceLimit', '分析修订达到上限。');
      const summary: AnalysisSummary = {
        id: input.analysisId,
        sourceId: input.sourceId,
        revision,
        purpose: input.purpose,
        method: input.method,
        mode: input.mode,
        createdAt: before?.createdAt ?? now,
        updatedAt: now,
        createdBy: before?.createdBy ?? actor,
        updatedBy: actor,
      };
      const value: LibraryAnalysis = { ...summary, provenance: input.provenance, contents };
      this.db.transaction(() => {
        check();
        verify();
        this.store.trashRevision(input.analysisId, revision);
        this.db
          .insert(tables.analysisVersions)
          .values({ analysisId: input.analysisId, revision, value })
          .run();
        this.db
          .insert(tables.analyses)
          .values({ id: input.analysisId, sourceId: input.sourceId, value: summary })
          .onConflictDoUpdate({ target: tables.analyses.id, set: { value: summary } })
          .run();
        receipt = { ...receipt, state: 'committed', revision };
        this.outcome(input.requestId, receipt);
      });
      this.store.changed();
    } catch (error) {
      // A committed transaction remains authoritative even if delivery/notification fails.
      const saved = this.request(input.requestId)!.value;
      if (saved.state !== 'committed') {
        const problem = failure(error);
        receipt = {
          ...saved,
          state: 'rejected',
          error: { ...problem, message: problem.message.slice(0, 512) },
        };
        this.outcome(input.requestId, receipt);
        this.store.changed();
      } else receipt = saved;
    }
    authorize();
    signal?.throwIfAborted();
    this.store.access(input.libraryId, true);
    return receipt;
  }
  state(sourceId: string): 'notGenerated' | 'generated' | 'scoreOnly' {
    const full = this.db
      .select({ id: tables.analyses.id })
      .from(tables.analyses)
      .where(
        and(
          eq(tables.analyses.sourceId, sourceId),
          eq(tables.analyses.active, true),
          sql`json_extract(${tables.analyses.value}, '$.mode') = 'full'`,
        ),
      )
      .limit(1)
      .get();
    if (full) return 'generated';
    return this.db
      .select({ id: tables.analyses.id })
      .from(tables.analyses)
      .where(
        and(
          eq(tables.analyses.sourceId, sourceId),
          eq(tables.analyses.active, true),
          sql`${tables.analyses.value} IS NOT NULL`,
        ),
      )
      .limit(1)
      .get()
      ? 'scoreOnly'
      : 'notGenerated';
  }
  owners(sourceId: string, after: string): string[] {
    const rows = this.db.all<{ id: string }>(
      sql`SELECT id FROM analyses WHERE sourceId = ${sourceId} AND id > ${after} ORDER BY id LIMIT 100`,
    );
    return rows.map((r) => r.id);
  }
  async discard(analysisId: string, check: () => void) {
    await Promise.allSettled(
      [...this.pending.values()].filter((p) => p.analysisId === analysisId).map((p) => p.run),
    );
    await discardContent(this.directory, analysisId, check);
    check();
    this.db.transaction(() => {
      this.db
        .delete(tables.analysisFiles)
        .where(eq(tables.analysisFiles.analysisId, analysisId))
        .run();
      this.db
        .delete(tables.analysisVersions)
        .where(eq(tables.analysisVersions.analysisId, analysisId))
        .run();
      // Keep only the fingerprint and deletion outcome, never deleted provenance or body manifests.
      this.db
        .update(tables.analysisRequests)
        .set({
          value: sql`json_object('libraryId', libraryId, 'requestId', requestId, 'analysisId', analysisId, 'state', 'rejected', 'error', json_object('code', 'objectDeleted', 'message', '分析已永久删除。'))`,
        })
        .where(eq(tables.analysisRequests.analysisId, analysisId))
        .run();
    });
  }
}
