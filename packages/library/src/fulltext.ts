import { setImmediate } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { failure } from '@scholoom/platform/node';
import { type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  checkFulltextDefinition,
  type FulltextCoverage,
  type FulltextDocument,
  type FulltextHit,
  type FulltextInputs,
  type FulltextJob,
  type FulltextOutputs,
  type FulltextScope,
  fulltextLimits,
  fulltextStates,
  type LibraryInputs,
  type LibraryOutputs,
  validateFulltext,
} from '@scholoom/protocol/library';
import type Database from 'better-sqlite3';

type Position = FulltextHit['position'];
type Current = {
  key: string;
  kind: 'note' | 'attachment';
  objectId: string;
  sourceId: string | null;
  basis: string;
  title: string;
  originalName: string | null;
  groupKey: string;
  groupTitle: string;
};
type Fragment = { id: number; documentKey: string; quote: string; position: string };
type Store = {
  database(): Database.Database;
  access(libraryId: string, write?: boolean): void;
  revision(): number;
  source(id: string): void;
  note(input: LibraryInputs['library.note']): Promise<LibraryOutputs['library.note']>;
  attachment(id: string, signal: AbortSignal): Promise<void>;
  pdfInfo(
    input: LibraryInputs['library.pdfInfo'],
    signal: AbortSignal,
  ): Promise<LibraryOutputs['library.pdfInfo']>;
  pdfPage(
    input: LibraryInputs['library.readPdfPage'],
    signal: AbortSignal,
  ): Promise<LibraryOutputs['library.readPdfPage']>;
  documentInfo(
    input: LibraryInputs['library.documentInfo'],
    signal: AbortSignal,
  ): Promise<LibraryOutputs['library.documentInfo']>;
  documentSection(
    input: LibraryInputs['library.readDocumentSection'],
    signal: AbortSignal,
  ): Promise<LibraryOutputs['library.readDocumentSection']>;
};
const currentSQL = `SELECT 'note:'||n.id AS key, 'note' AS kind, n.id AS objectId,n.sourceId,
  json_extract(n.value,'$.revision')||':'||n.file AS basis,json_extract(n.value,'$.title') AS title,NULL AS originalName,
  CASE WHEN n.sourceId IS NULL THEN 'note:'||n.id ELSE 'source:'||n.sourceId END AS groupKey,
  coalesce(json_extract(s.value,'$.metadata.title'),json_extract(n.value,'$.title')) AS groupTitle
  FROM notes n LEFT JOIN sources s ON s.id=n.sourceId WHERE n.active=1 AND (n.sourceId IS NULL OR s.active=1)
  UNION ALL SELECT 'attachment:'||a.id,'attachment',a.id,a.sourceId,
  json_extract(a.value,'$.value.materialVersionId'),json_extract(a.value,'$.value.name'),json_extract(a.value,'$.value.originalName'),
  CASE WHEN a.sourceId IS NULL THEN 'attachment:'||a.id ELSE 'source:'||a.sourceId END,
  coalesce(json_extract(s.value,'$.metadata.title'),json_extract(a.value,'$.value.name'))
  FROM attachments a LEFT JOIN sources s ON s.id=a.sourceId WHERE a.active=1 AND (a.sourceId IS NULL OR s.active=1)`;
const live = `WITH current AS (${currentSQL})`;
const fold = (value: string) => value.normalize('NFC').toLowerCase();
const now = () => new Date().toISOString();
const parse = <T>(row: { value: string }): T => JSON.parse(row.value) as T;
const stateSQL = `CASE WHEN d.key IS NULL THEN 'pending' WHEN d.basis<>c.basis THEN 'stale' ELSE json_extract(d.value,'$.state') END`;

/** Rebuildable discovery data; every delivered excerpt still crosses the original reader. */
export class LibraryFulltext {
  private active: { id: string; controller: AbortController; done: Promise<void> } | undefined;
  private stopped = false;
  private deadline: number | undefined;
  private unavailable = false;
  constructor(private readonly store: Store) {}
  private get db() {
    return this.store.database();
  }
  initialize() {
    try {
      const exists = this.db
        .prepare("SELECT name FROM sqlite_master WHERE name='fulltext_fts'")
        .get();
      if (
        !exists &&
        (this.db.prepare('SELECT count(*) n FROM fulltext_fragments').get() as { n: number }).n > 0
      )
        throw new Error('missing index');
      this.db.exec(
        "CREATE VIRTUAL TABLE IF NOT EXISTS fulltext_fts USING fts5(folded,tokenize='trigram')",
      );
      this.db.function('scholoom_fulltext_check', () => {
        if (this.deadline !== undefined && performance.now() > this.deadline)
          throw new OperationError('resourceLimit', '正文查询计算量超限，请缩小范围。');
        return 1;
      });
      for (const row of this.db
        .prepare(
          "SELECT value FROM fulltext_jobs WHERE json_extract(value,'$.state') IN ('queued','running','stopping')",
        )
        .all() as { value: string }[]) {
        const job = parse<FulltextJob>(row);
        this.saveJob({
          ...job,
          state: 'interrupted',
          updatedAt: now(),
          error: { code: 'outcomeUnknown', message: '上次准备未确认结束，请核查后明确重新准备。' },
        });
      }
      for (const { documentKey } of this.db
        .prepare(
          "SELECT DISTINCT documentKey FROM fulltext_fragments WHERE documentKey LIKE 'stage:%' OR documentKey LIKE 'retired:%'",
        )
        .all() as { documentKey: string }[]) {
        this.db
          .prepare(
            'DELETE FROM fulltext_fts WHERE rowid IN (SELECT id FROM fulltext_fragments WHERE documentKey=?)',
          )
          .run(documentKey);
        this.db.prepare('DELETE FROM fulltext_fragments WHERE documentKey=?').run(documentKey);
      }
      this.db
        .prepare(
          "INSERT OR REPLACE INTO fulltext_meta(key,value) SELECT 'bytes',coalesce(sum(bytes),0) FROM fulltext_fragments",
        )
        .run();
    } catch {
      this.unavailable = true;
    }
  }
  private revision() {
    return Number(
      (
        this.db.prepare("SELECT value FROM fulltext_meta WHERE key='revision'").get() as {
          value: string;
        }
      ).value,
    );
  }
  private advance() {
    this.db
      .prepare("UPDATE fulltext_meta SET value=CAST(value AS INTEGER)+1 WHERE key='revision'")
      .run();
  }
  private input(method: keyof FulltextInputs, input: { libraryId: string }, write = false) {
    this.store.access(input.libraryId, write);
    if (this.unavailable && method !== 'library.prepareFulltext')
      throw new OperationError(
        'unavailable',
        '正文索引不可用，请明确重建；题录和原材料仍可独立读取。',
      );
    if (!validateFulltext(method, 'params', input))
      throw new OperationError('invalidRequest', '正文搜索请求不符合契约。');
    if (Buffer.byteLength(JSON.stringify(input)) > fulltextLimits.definitionBytes * 2)
      throw new OperationError('resourceLimit', '正文搜索范围超过容量。');
  }
  private scope(scope: FulltextScope): { where: string; args: string[] } {
    for (const id of scope.sourceIds ?? []) this.store.source(id);
    const args: string[] = [...scope.kinds];
    let where = `c.kind IN (${scope.kinds.map(() => '?').join(',')})`;
    if (scope.sourceIds) {
      where += ` AND c.sourceId IN (${scope.sourceIds.map(() => '?').join(',')})`;
      args.push(...scope.sourceIds);
    }
    return { where, args };
  }
  private current(key: string): Current | undefined {
    const split = key.indexOf(':');
    return this.db
      .prepare(`${live} SELECT * FROM current WHERE kind=? AND objectId=?`)
      .get(key.slice(0, split), key.slice(split + 1)) as Current | undefined;
  }
  private same(item: Current) {
    const current = this.current(item.key);
    if (!current) throw new OperationError('objectDeleted', '原正文对象已不可用。');
    if (current.basis !== item.basis)
      throw new OperationError('contentChanged', '正文版本已变化。');
  }
  private document(item: Current): FulltextDocument {
    const row = this.db
      .prepare('SELECT value,basis FROM fulltext_documents WHERE key=?')
      .get(item.key) as { value: string; basis: string } | undefined;
    const previous = row ? parse<FulltextDocument>(row) : undefined;
    return {
      key: item.key,
      kind: item.kind,
      objectId: item.objectId,
      ...(item.sourceId ? { sourceId: item.sourceId } : {}),
      basis: item.basis,
      title: item.title,
      state: row ? (row.basis === item.basis ? (previous?.state ?? 'failed') : 'stale') : 'pending',
      ...(previous?.checkedAt ? { checkedAt: previous.checkedAt } : {}),
      ...(previous?.error ? { error: previous.error } : {}),
    };
  }
  private coverage(scope: FulltextScope): FulltextCoverage {
    const { where, args } = this.scope(scope);
    const rows = this.db
      .prepare(
        `${live} SELECT ${stateSQL} AS state,count(*) AS total,max(json_extract(d.value,'$.checkedAt')) AS checked FROM current c LEFT JOIN fulltext_documents d ON d.key=c.key WHERE ${where} GROUP BY 1`,
      )
      .all(...args) as {
      state: FulltextDocument['state'];
      total: number;
      checked: string | null;
    }[];
    const counts = Object.fromEntries(
      fulltextStates.map((s) => [s, 0]),
    ) as FulltextCoverage['counts'];
    let lastCheckedAt: string | undefined;
    for (const r of rows) {
      counts[r.state] = r.total;
      if (r.checked && (!lastCheckedAt || r.checked > lastCheckedAt)) lastCheckedAt = r.checked;
    }
    return {
      scope,
      libraryRevision: this.store.revision(),
      indexRevision: this.revision(),
      physicalFiles: 'checkedAtIndexingAndForReturnedHits',
      counts,
      ...(lastCheckedAt ? { lastCheckedAt } : {}),
    };
  }
  status(
    input: FulltextInputs['library.fulltextStatus'],
  ): FulltextOutputs['library.fulltextStatus'] {
    this.input('library.fulltextStatus', input);
    const scope: FulltextScope = {
      kinds: input.kinds,
      ...(input.sourceIds ? { sourceIds: input.sourceIds } : {}),
    };
    const { where, args } = this.scope(scope),
      offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .prepare(`${live} SELECT c.* FROM current c WHERE ${where} ORDER BY c.key LIMIT ? OFFSET ?`)
      .all(...args, limit + 1, offset) as Current[];
    const job = this.active ? this.jobValue(input.libraryId, this.active.id) : undefined;
    return {
      coverage: this.coverage(scope),
      documents: rows.slice(0, limit).map((row) => this.document(row)),
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
      ...(job ? { job } : {}),
    };
  }
  private jobValue(libraryId: string, requestId: string): FulltextJob {
    const row = this.db
      .prepare('SELECT value,libraryId FROM fulltext_jobs WHERE requestId=?')
      .get(requestId) as { value: string; libraryId: string } | undefined;
    if (!row) throw new OperationError('notFound', '未找到原索引准备请求。');
    if (row.libraryId !== libraryId)
      throw new OperationError('instanceMismatch', '索引请求属于原库。');
    return parse<FulltextJob>(row);
  }
  job(input: FulltextInputs['library.fulltextJob']): FulltextOutputs['library.fulltextJob'] {
    this.input('library.fulltextJob', input);
    const job = this.jobValue(input.libraryId, input.requestId),
      offset = input.offset ?? 0,
      limit = input.limit ?? 25;
    const rows = this.db
      .prepare('SELECT value FROM fulltext_results WHERE requestId=? ORDER BY key LIMIT ? OFFSET ?')
      .all(input.requestId, limit + 1, offset) as { value: string }[];
    return {
      job,
      documents: rows.slice(0, limit).map((row) => parse<FulltextDocument>(row)),
      ...(rows.length > limit ? { nextOffset: offset + limit } : {}),
    };
  }
  private saveJob(job: FulltextJob) {
    this.db
      .prepare('UPDATE fulltext_jobs SET value=? WHERE requestId=?')
      .run(JSON.stringify(job), job.requestId);
  }
  prepare(
    input: FulltextInputs['library.prepareFulltext'],
    actor: CallContext['principal'],
    authorize: () => void = () => {},
  ): FulltextJob {
    this.input('library.prepareFulltext', input, true);
    authorize();
    const scope: FulltextScope = {
      kinds: input.kinds,
      ...(input.sourceIds ? { sourceIds: input.sourceIds } : {}),
    };
    this.scope(scope);
    const old = this.db
      .prepare('SELECT request FROM fulltext_jobs WHERE requestId=?')
      .get(input.requestId) as { request: string } | undefined;
    if (old) {
      if (!isDeepStrictEqual(JSON.parse(old.request), { input, actor }))
        throw new OperationError('invalidRequest', '请求身份已用于其它内容或调用者。');
      return this.jobValue(input.libraryId, input.requestId);
    }
    if (this.stopped) throw new OperationError('shuttingDown', '索引准备正在停止。');
    if (this.active) throw new OperationError('resourceLimit', '已有正文准备任务，请等待或取消。');
    if (this.unavailable) {
      if (input.mode !== 'rebuild')
        throw new OperationError('unavailable', '正文索引不可用，请明确重建。');
      this.db.exec(
        "DROP TABLE IF EXISTS fulltext_fts; DELETE FROM fulltext_fragments; DELETE FROM fulltext_documents; CREATE VIRTUAL TABLE fulltext_fts USING fts5(folded,tokenize='trigram');",
      );
      this.unavailable = false;
      this.initialize();
      if (this.unavailable)
        throw new OperationError('unavailable', '正文索引重建初始化失败，原材料已保留。');
      this.advance();
    }
    const time = now();
    const job: FulltextJob = {
      libraryId: input.libraryId,
      requestId: input.requestId,
      mode: input.mode,
      scope,
      state: 'queued',
      createdAt: time,
      updatedAt: time,
      processed: 0,
      actor,
    };
    this.db
      .prepare('INSERT INTO fulltext_jobs VALUES (?,?,?,?)')
      .run(job.requestId, job.libraryId, JSON.stringify({ input, actor }), JSON.stringify(job));
    const controller = new AbortController();
    const done = this.run(job, controller.signal, authorize).finally(() => {
      if (this.active?.id === job.requestId) this.active = undefined;
    });
    this.active = { id: job.requestId, controller, done };
    return job;
  }
  cancel(input: FulltextInputs['library.cancelFulltext']): FulltextJob {
    this.input('library.cancelFulltext', input, true);
    const job = this.jobValue(input.libraryId, input.requestId);
    if (this.active?.id === job.requestId) {
      const next = { ...job, state: 'stopping' as const, updatedAt: now() };
      this.saveJob(next);
      this.active.controller.abort();
      return next;
    }
    return job;
  }
  private async run(job: FulltextJob, signal: AbortSignal, authorize: () => void) {
    const check = () => {
      signal.throwIfAborted();
      this.store.access(job.libraryId, true);
      authorize();
    };
    try {
      await setImmediate();
      check();
      job = { ...job, state: 'running', updatedAt: now() };
      this.saveJob(job);
      let after = '';
      const { where, args } = this.scope(job.scope);
      for (;;) {
        check();
        const items = this.db
          .prepare(
            `${live} SELECT c.* FROM current c WHERE ${where} AND c.key>? ORDER BY c.key LIMIT 100`,
          )
          .all(...args, after) as Current[];
        if (!items.length) break;
        for (const item of items) {
          check();
          let document = this.document(item);
          let confirmed = false;
          const confirm = () => {
            this.db
              .prepare('INSERT OR REPLACE INTO fulltext_results VALUES (?,?,?)')
              .run(job.requestId, item.key, JSON.stringify(document));
            job = { ...job, processed: job.processed + 1, updatedAt: now() };
            this.saveJob(job);
            confirmed = true;
          };
          try {
            await this.verifyObject(item, job.libraryId, signal);
            check();
            this.same(item);
            if (job.mode !== 'refresh' || !['ready', 'noText'].includes(document.state)) {
              const fragments: { quote: string; position: Position }[] = [];
              let bytes = 0;
              document = { ...document, state: 'ready', checkedAt: now() };
              delete document.error;
              try {
                for await (const part of this.parts(item, job.libraryId, signal)) {
                  check();
                  for (const fragment of this.split(part.text, part.position)) {
                    bytes += Buffer.byteLength(fragment.quote);
                    if (
                      bytes > fulltextLimits.attachmentBytes ||
                      fragments.length >= fulltextLimits.fragments
                    )
                      throw new OperationError(
                        'resourceLimit',
                        '本材料提取已达到容量，保留实际部分覆盖。',
                      );
                    fragments.push(fragment);
                  }
                  await setImmediate();
                }
                if (!fragments.length) document.state = 'noText';
              } catch (error) {
                if (error instanceof OperationError && error.code === 'resourceLimit') {
                  document.state = 'partial';
                  document.error = failure(error);
                } else throw error;
              }
              check();
              this.same(item);
              const staged = `stage:${job.requestId}:${item.key}`;
              try {
                const used = Number(
                  (
                    this.db.prepare("SELECT value FROM fulltext_meta WHERE key='bytes'").get() as {
                      value: string;
                    }
                  ).value,
                );
                if (used + bytes > fulltextLimits.libraryBytes)
                  throw new OperationError('resourceLimit', '正文索引达到库容量，请缩小准备范围。');
                const insert = this.db.prepare(
                  'INSERT INTO fulltext_fragments(documentKey,groupKey,quote,folded,position,bytes) VALUES (?,?,?,?,?,?)',
                );
                const index = this.db.prepare(
                  'INSERT INTO fulltext_fts(rowid,folded) VALUES (?,?)',
                );
                for (let batch = 0; batch < fragments.length; batch += 16) {
                  check();
                  this.same(item);
                  this.db.transaction(() => {
                    for (const f of fragments.slice(batch, batch + 16)) {
                      check();
                      const folded = fold(f.quote);
                      const r = insert.run(
                        staged,
                        item.groupKey,
                        f.quote,
                        folded,
                        JSON.stringify(f.position),
                        Buffer.byteLength(f.quote),
                      );
                      index.run(r.lastInsertRowid, folded);
                      this.db
                        .prepare(
                          "UPDATE fulltext_meta SET value=CAST(value AS INTEGER)+? WHERE key='bytes'",
                        )
                        .run(Buffer.byteLength(f.quote));
                    }
                  })();
                  await setImmediate();
                }
                check();
                this.same(item);
                this.db.transaction(() => {
                  const current = this.current(item.key);
                  if (!current) throw new OperationError('objectDeleted', '原正文对象已不可用。');
                  this.db
                    .prepare('UPDATE fulltext_fragments SET documentKey=? WHERE documentKey=?')
                    .run(`retired:${job.requestId}:${item.key}`, item.key);
                  this.db
                    .prepare(
                      'UPDATE fulltext_fragments SET documentKey=?,groupKey=? WHERE documentKey=?',
                    )
                    .run(item.key, current.groupKey, staged);
                  this.publishDocument(document);
                  this.advance();
                  confirm();
                })();
              } finally {
                await this.clearFragments(staged);
                await this.clearFragments(`retired:${job.requestId}:${item.key}`);
              }
            }
          } catch (error) {
            if (signal.aborted && failure(error).code === 'outcomeUnknown') throw error;
            check();
            document = {
              ...document,
              state:
                /\.(pdf|epub|html?)$/i.test(item.originalName ?? '') || item.kind === 'note'
                  ? 'failed'
                  : 'unsupported',
              checkedAt: now(),
              error: failure(error),
            };
            if (document.error?.code === 'permissionDenied') throw error;
            const current = this.current(item.key);
            if (!current) {
              after = item.key;
              await setImmediate();
              continue;
            }
            const previous = this.document(current);
            if (
              previous.basis !== item.basis ||
              !['ready', 'noText', 'partial'].includes(previous.state)
            )
              this.db.transaction(() => {
                this.clearObject(item.key);
                this.publishDocument(document);
                this.advance();
              })();
          }
          if (confirmed) {
            after = item.key;
            await setImmediate();
            continue;
          }
          check();
          confirm();
          after = item.key;
          await setImmediate();
        }
      }
      check();
      this.saveJob({ ...job, state: 'completed', updatedAt: now() });
    } catch (error) {
      const info = failure(error);
      this.saveJob({
        ...job,
        state:
          signal.aborted && !this.stopped && info.code !== 'outcomeUnknown'
            ? 'cancelled'
            : 'interrupted',
        updatedAt: now(),
        error: info,
      });
    }
  }
  private publishDocument(document: FulltextDocument) {
    const current = this.current(document.key);
    if (current) {
      document = { ...document, title: current.title };
      if (current.sourceId) document.sourceId = current.sourceId;
      else delete document.sourceId;
    }
    this.db
      .prepare('INSERT OR REPLACE INTO fulltext_documents VALUES (?,?,?,?,?,?)')
      .run(
        document.key,
        document.kind,
        document.objectId,
        document.sourceId ?? null,
        document.basis,
        JSON.stringify(document),
      );
  }
  private clearObject(key: string) {
    this.db
      .prepare(
        "UPDATE fulltext_meta SET value=CAST(value AS INTEGER)-(SELECT coalesce(sum(bytes),0) FROM fulltext_fragments WHERE documentKey=?) WHERE key='bytes'",
      )
      .run(key);
    try {
      this.db
        .prepare(
          'DELETE FROM fulltext_fts WHERE rowid IN (SELECT id FROM fulltext_fragments WHERE documentKey=?)',
        )
        .run(key);
    } catch (error) {
      this.unavailable = true;
      throw error;
    }
    this.db.prepare('DELETE FROM fulltext_fragments WHERE documentKey=?').run(key);
    this.db.prepare('DELETE FROM fulltext_documents WHERE key=?').run(key);
  }
  private async clearFragments(key: string) {
    for (;;) {
      const ids = this.db
        .prepare('SELECT id FROM fulltext_fragments WHERE documentKey=? LIMIT 100')
        .all(key) as { id: number }[];
      if (!ids.length) return;
      this.db.transaction(() => {
        for (const { id } of ids) {
          this.db
            .prepare(
              "UPDATE fulltext_meta SET value=CAST(value AS INTEGER)-(SELECT bytes FROM fulltext_fragments WHERE id=?) WHERE key='bytes'",
            )
            .run(id);
          this.db.prepare('DELETE FROM fulltext_fts WHERE rowid=?').run(id);
          this.db.prepare('DELETE FROM fulltext_fragments WHERE id=?').run(id);
        }
      })();
      await setImmediate();
    }
  }
  reparent(id: string, sourceId: string | null) {
    const key = `attachment:${id}`;
    this.db
      .prepare('UPDATE fulltext_fragments SET groupKey=? WHERE documentKey=?')
      .run(sourceId === null ? key : `source:${sourceId}`, key);
    this.db
      .prepare(
        "UPDATE fulltext_documents SET sourceId=?,value=CASE WHEN ? IS NULL THEN json_remove(value,'$.sourceId') ELSE json_set(value,'$.sourceId',?) END WHERE key=?",
      )
      .run(sourceId, sourceId, sourceId, key);
  }
  discard(kind: 'source' | 'attachment' | 'note' | 'analysis', id: string) {
    const keys =
      kind === 'source'
        ? (
            this.db.prepare('SELECT key FROM fulltext_documents WHERE sourceId=?').all(id) as {
              key: string;
            }[]
          ).map((r) => r.key)
        : [`${kind}:${id}`];
    for (const key of keys) {
      const staged = this.active ? `stage:${this.active.id}:${key}` : undefined;
      const retired = this.active ? `retired:${this.active.id}:${key}` : undefined;
      if (staged) this.clearObject(staged);
      if (retired) this.clearObject(retired);
      this.clearObject(key);
      this.db.prepare('DELETE FROM fulltext_results WHERE key=?').run(key);
    }
    if (keys.length) this.advance();
  }
  static clearSnapshot(db: Database.Database) {
    db.exec(
      "DELETE FROM fulltext_fragments; DELETE FROM fulltext_documents; DELETE FROM fulltext_results; DELETE FROM fulltext_jobs; DROP TABLE IF EXISTS fulltext_fts; UPDATE fulltext_meta SET value='0'; VACUUM;",
    );
  }
  private async verifyObject(item: Current, libraryId: string, signal: AbortSignal) {
    if (item.kind === 'note') {
      const note = await this.store.note({ libraryId, noteId: item.objectId });
      if (note.basis !== item.basis)
        throw new OperationError('contentChanged', '笔记正文依据已变化。');
    } else await this.store.attachment(item.objectId, signal);
    signal.throwIfAborted();
    this.same(item);
  }
  private *split(
    text: string,
    position: Position,
  ): Generator<{ quote: string; position: Position }> {
    const graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)];
    let start = 0;
    while (start < graphemes.length) {
      let end = start,
        units = 0,
        points = 0;
      while (end < graphemes.length) {
        const s = graphemes[end]?.segment ?? '';
        const n = [...fold(s)].length;
        if (
          units + s.length > fulltextLimits.fragmentLength ||
          points + n > fulltextLimits.fragmentCodepoints
        )
          break;
        units += s.length;
        points += n;
        end++;
      }
      if (end === start) throw new OperationError('resourceLimit', '文字组合超过分片容量。');
      const offset = graphemes[start]?.index ?? 0,
        stop = end < graphemes.length ? (graphemes[end]?.index ?? text.length) : text.length;
      const quote = text.slice(offset, stop);
      if (quote.trim())
        yield {
          quote,
          position: { ...position, offset: position.offset + offset, end: position.offset + stop },
        };
      if (end === graphemes.length) break;
      let next = end,
        overlap = 0;
      while (next > start + 1 && overlap < fulltextLimits.overlapCodepoints) {
        next--;
        overlap += [...fold(graphemes[next]?.segment ?? '')].length;
      }
      if (overlap < fulltextLimits.overlapCodepoints)
        throw new OperationError('resourceLimit', '文字组合无法保持完整查询重叠。');
      start = next;
    }
  }
  private async *parts(
    item: Current,
    libraryId: string,
    signal: AbortSignal,
  ): AsyncGenerator<{ text: string; position: Position }> {
    if (item.kind === 'note') {
      const note = await this.store.note({ libraryId, noteId: item.objectId });
      yield { text: note.content, position: { kind: 'text', offset: 0, end: note.content.length } };
      return;
    }
    const ref = { attachmentId: item.objectId, materialVersionId: item.basis };
    const name = item.originalName ?? '';
    if (/\.pdf$/i.test(name)) {
      const info = await this.store.pdfInfo(ref, signal);
      for (let pageIndex = 0; pageIndex < info.pageCount; pageIndex++) {
        let offset = 0,
          carry = '';
        for (;;) {
          signal.throwIfAborted();
          const part = await this.store.pdfPage(
            { ...ref, pageIndex, offset, limit: 32768 },
            signal,
          );
          yield {
            text: carry + part.text,
            position: {
              kind: 'pdf',
              pageIndex,
              offset: offset - carry.length,
              end: offset + part.text.length,
            },
          };
          if (part.nextOffset === undefined) break;
          carry = (carry + part.text).slice(-1024);
          offset = part.nextOffset;
        }
      }
      return;
    }
    if (!/\.(epub|html?)$/i.test(name))
      throw new OperationError('invalidRequest', '此附件格式尚不支持正文提取。');
    let directoryOffset = 0;
    for (;;) {
      const info = await this.store.documentInfo(
        { ...ref, offset: directoryOffset, limit: 100 },
        signal,
      );
      for (const section of info.sections) {
        let offset = 0,
          carry = '';
        for (;;) {
          signal.throwIfAborted();
          const part = await this.store.documentSection(
            { ...ref, sectionId: section.id, offset, limit: 32768, textOnly: true },
            signal,
          );
          yield {
            text: carry + part.text,
            position: {
              kind: 'document',
              sectionId: section.id,
              normalizationVersion: 1,
              offset: offset - carry.length,
              end: offset + part.text.length,
            },
          };
          if (part.nextOffset === undefined) break;
          carry = (carry + part.text).slice(-1024);
          offset = part.nextOffset;
        }
      }
      if (info.nextOffset === undefined) break;
      directoryOffset = info.nextOffset;
    }
  }
  async search(
    input: FulltextInputs['library.searchFulltext'],
    authorize: () => void = () => {},
    signal?: AbortSignal,
  ): Promise<FulltextOutputs['library.searchFulltext']> {
    this.input('library.searchFulltext', input);
    authorize();
    const needle = checkFulltextDefinition(input.definition),
      scope: FulltextScope = {
        kinds: input.definition.kinds,
        ...(input.definition.sourceIds ? { sourceIds: input.definition.sourceIds } : {}),
      };
    const { where, args } = this.scope(scope),
      revision = this.store.revision(),
      indexRevision = this.revision();
    if (
      input.cursor &&
      (!isDeepStrictEqual(input.cursor.definition, input.definition) ||
        input.cursor.libraryRevision !== revision ||
        input.cursor.indexRevision !== indexRevision)
    )
      throw new OperationError('contentChanged', '正文查询依据已变化，请重查。');
    let candidates: { key: string; title: string; sourceId: string | null }[];
    const matches =
      [...needle].length >= 3
        ? 'f.id IN (SELECT rowid FROM fulltext_fts WHERE fulltext_fts MATCH ?) AND '
        : '';
    const queryArgs = [
      ...args,
      ...(matches ? [`"${needle.replaceAll('"', '""')}"`] : []),
      needle,
      input.cursor?.after ?? '',
      (input.limit ?? 25) + 1,
    ];
    this.deadline = performance.now() + fulltextLimits.queryMs;
    try {
      candidates = this.db
        .prepare(
          `${live} SELECT f.groupKey AS key,min(c.groupTitle) AS title,c.sourceId FROM fulltext_fragments f INDEXED BY fulltext_fragment_group JOIN fulltext_documents d ON d.key=f.documentKey JOIN current c ON c.kind=d.kind AND c.objectId=d.objectId AND c.basis=d.basis WHERE ${where} AND ${matches} scholoom_fulltext_check() AND instr(f.folded,?)>0 AND f.groupKey>? GROUP BY f.groupKey ORDER BY f.groupKey LIMIT ?`,
        )
        .all(...queryArgs) as typeof candidates;
      this.db.prepare('SELECT scholoom_fulltext_check()').get();
    } finally {
      this.deadline = undefined;
    }
    const limit = input.limit ?? 25,
      groups: FulltextOutputs['library.searchFulltext']['groups'] = [],
      obstacles: FulltextOutputs['library.searchFulltext']['obstacles'] = [];
    const controller = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(30000)]);
    const verified = new Map<string, LibraryOutputs['library.note'] | true>();
    let last = input.cursor?.after ?? '',
      bytes = 0;
    for (const group of candidates.slice(0, limit)) {
      controller.throwIfAborted();
      authorize();
      this.store.access(input.libraryId);
      const rows = this.db
        .prepare(
          `${live} SELECT f.id,f.documentKey,f.quote,f.position FROM fulltext_fragments f JOIN fulltext_documents d ON d.key=f.documentKey JOIN current c ON c.kind=d.kind AND c.objectId=d.objectId AND c.basis=d.basis WHERE ${where} AND ${group.sourceId ? 'c.sourceId=?' : 'c.key=?'} AND f.groupKey=? AND instr(f.folded,?)>0 ORDER BY c.kind,c.objectId,f.id LIMIT 3`,
        )
        .all(...args, group.sourceId ?? group.key, group.key, needle) as Fragment[];
      const hits: FulltextHit[] = [];
      for (const row of rows) {
        const item = this.current(row.documentKey);
        if (!item) throw new OperationError('contentChanged', '正文对象已变化。');
        const position = JSON.parse(row.position) as Position;
        try {
          let content: string;
          if (item.kind === 'note') {
            let note = verified.get(item.key) as LibraryOutputs['library.note'] | undefined;
            if (!note) {
              note = await this.store.note({ libraryId: input.libraryId, noteId: item.objectId });
              verified.set(item.key, note);
            }
            if (note.basis !== item.basis)
              throw new OperationError('contentChanged', '笔记依据已变化。');
            content = note.content.slice(position.offset, position.end);
          } else {
            if (!verified.has(item.key)) {
              await this.verifyObject(item, input.libraryId, controller);
              verified.set(item.key, true);
            }
            const ref = {
              attachmentId: item.objectId,
              materialVersionId: item.basis,
              offset: position.offset,
              limit: position.end - position.offset,
            };
            content =
              position.kind === 'pdf'
                ? (
                    await this.store.pdfPage(
                      { ...ref, pageIndex: position.pageIndex ?? 0 },
                      controller,
                    )
                  ).text
                : (
                    await this.store.documentSection(
                      { ...ref, sectionId: position.sectionId ?? '', textOnly: true },
                      controller,
                    )
                  ).text;
          }
          authorize();
          this.store.access(input.libraryId);
          this.same(item);
          if (content !== row.quote)
            throw new OperationError('contentChanged', '命中片段与原材料不一致。');
          hits.push({
            key: item.key,
            kind: item.kind,
            objectId: item.objectId,
            title: item.title,
            basis: item.basis,
            quote: content,
            position,
            ref:
              item.kind === 'note'
                ? { source: 'note', libraryId: input.libraryId, noteId: item.objectId }
                : {
                    source: 'library',
                    libraryId: input.libraryId,
                    attachmentId: item.objectId,
                    materialVersionId: item.basis,
                  },
          });
        } catch (error) {
          const info = failure(error);
          if (info.code === 'permissionDenied' || controller.aborted) throw error;
          obstacles.push({ key: item.key, error: info });
        }
      }
      const entry = {
        key: group.key,
        title: group.title,
        ...(group.sourceId ? { sourceId: group.sourceId } : {}),
        hits,
      };
      const size = Buffer.byteLength(JSON.stringify(entry));
      if (bytes + size > fulltextLimits.pageBytes - 65536) {
        if (!groups.length) throw new OperationError('resourceLimit', '正文查询首组超过容量。');
        break;
      }
      if (hits.length) groups.push(entry);
      bytes += size;
      last = group.key;
      await setImmediate();
    }
    authorize();
    this.store.access(input.libraryId);
    controller.throwIfAborted();
    if (this.store.revision() !== revision || this.revision() !== indexRevision)
      throw new OperationError('contentChanged', '查询期间库或正文索引已变化。');
    const coverage = this.coverage(scope);
    for (const key of new Set(obstacles.map((o) => o.key))) {
      const item = this.current(key);
      if (item) {
        const state = this.document(item).state;
        if (coverage.counts[state] > 0) coverage.counts[state]--;
        coverage.counts.failed++;
      }
    }
    const more =
      candidates.length > limit || (candidates.at(-1)?.key !== last && candidates.length > 0);
    const result = {
      libraryId: input.libraryId,
      libraryRevision: revision,
      indexRevision,
      groups,
      obstacles,
      coverage,
      ...(more
        ? {
            nextCursor: {
              definition: input.definition,
              after: last,
              libraryRevision: revision,
              indexRevision,
            },
          }
        : {}),
    };
    if (Buffer.byteLength(JSON.stringify(result)) > fulltextLimits.pageBytes)
      throw new OperationError('resourceLimit', '正文查询响应超过容量。');
    return result;
  }
  async close() {
    this.stopped = true;
    this.active?.controller.abort();
    await this.active?.done;
  }
}
