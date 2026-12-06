import { type KernelClient, KernelClientError } from '@scholoom/client';
import type { ContextItem } from '@scholoom/protocol';
import {
  checkFulltextDefinition,
  type FulltextDefinition,
  type FulltextDocument,
  type FulltextHit,
  type FulltextInputs,
  type FulltextJob,
  type FulltextOutputs,
  fulltextKinds,
  fulltextStates,
  type LibraryAttachment,
  type LibraryNote,
  validateFulltext,
} from '@scholoom/protocol/library';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useContextContribution } from '../context-contributions';
import { draftKey, readDraft, writeDraft } from '../drafts';
import { sameResourceRef } from '../resource-controller';
import { IconChevronLeft, IconChevronRight, IconExternalLink, IconPaperclip } from '../shell/icons';
import './fulltext-search.css';

const PAGE = 25;
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

type Kind = FulltextDefinition['kinds'][number];
type Coverage = FulltextOutputs['library.searchFulltext']['coverage'];
type Cursor = NonNullable<FulltextInputs['library.searchFulltext']['cursor']>;
type SearchPage = FulltextOutputs['library.searchFulltext'];
type StatusPage = FulltextOutputs['library.fulltextStatus'];
type PrepareInput = FulltextInputs['library.prepareFulltext'];
type Scope = { kinds: Kind[]; sourceIds?: string[] };
type Form = { text: string; kinds: Kind[]; selectedOnly: boolean };
type Feedback = { tone: 'status' | 'error'; text: string };

const KIND: Record<Kind, string> = { note: '笔记', attachment: '附件' };
const STATE: Record<(typeof fulltextStates)[number], string> = {
  pending: '待准备',
  ready: '已准备',
  stale: '需更新',
  partial: '部分覆盖',
  noText: '无可提取文字',
  unsupported: '不支持格式',
  failed: '失败',
};
const JOB: Record<FulltextJob['state'], string> = {
  queued: '排队中',
  running: '正在准备',
  completed: '本次任务已完成',
  stopping: '正在停止',
  cancelled: '已取消',
  interrupted: '已中断，待核查',
};
const MODE: Record<FulltextJob['mode'], string> = { refresh: '准备或更新', rebuild: '重建' };
const ACTIVE_JOB = new Set<FulltextJob['state']>(['queued', 'running', 'stopping']);

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';
const codeOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : '';
const uncertainPrepare = (error: unknown) =>
  !(error instanceof KernelClientError) ||
  ['outcomeUnknown', 'unavailable', 'shuttingDown', 'startupFailed'].includes(error.code);
const orderKinds = (values: readonly string[]): Kind[] => {
  const picked = new Set(values);
  const kinds = fulltextKinds.filter((kind) => picked.has(kind));
  return kinds.length ? [...kinds] : [...fulltextKinds];
};
const orderIds = (values: readonly string[] | undefined) =>
  [...new Set((values ?? []).filter((value) => typeof value === 'string' && value))].sort();
const scopeOf = (form: Form, ids: readonly string[]): Scope => ({
  kinds: [...form.kinds],
  ...(form.selectedOnly && ids.length ? { sourceIds: orderIds(ids) } : {}),
});
const scopeText = (scope: Scope) => {
  const kinds = scope.kinds.map((kind) => KIND[kind]).join('和');
  return scope.sourceIds?.length
    ? `${kinds} · 仅所选 ${scope.sourceIds.length} 篇文献`
    : `${kinds} · 全部文献`;
};
const shownTime = (value?: string) => {
  if (!value) return '时间未知';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : dateFormat.format(date);
};
const positionText = (position: FulltextHit['position']) =>
  position.kind === 'pdf'
    ? `PDF 第 ${(position.pageIndex ?? 0) + 1} 页`
    : position.kind === 'document'
      ? `文档章节 · 第 ${position.offset}–${position.end} 字符`
      : '笔记正文';

const readForm = (key: string): Form | undefined => {
  try {
    const value = JSON.parse(readDraft(key) || 'null') as Record<string, unknown> | null;
    if (!value || typeof value.text !== 'string' || !Array.isArray(value.kinds)) return;
    if (
      !value.kinds.length ||
      value.kinds.some((kind) => typeof kind !== 'string' || !fulltextKinds.includes(kind as Kind))
    )
      return;
    return {
      text: value.text,
      kinds: orderKinds(value.kinds as string[]),
      selectedOnly: value.selectedOnly === true,
    };
  } catch {
    /* A damaged draft stays in storage for diagnosis. */
  }
  return undefined;
};
const readApplied = (key: string, libraryId: string): FulltextDefinition | undefined => {
  try {
    const value = JSON.parse(readDraft(key) || 'null');
    if (
      !validateFulltext('library.searchFulltext', 'params', {
        libraryId,
        definition: value,
        limit: PAGE,
      })
    )
      return;
    const definition = value as FulltextDefinition;
    checkFulltextDefinition(definition);
    return {
      version: 1,
      text: definition.text,
      kinds: orderKinds(definition.kinds),
      ...(definition.sourceIds ? { sourceIds: orderIds(definition.sourceIds) } : {}),
    };
  } catch {
    /* An invalid applied definition is not a current query. */
  }
  return undefined;
};
const readPending = (key: string, libraryId: string): PrepareInput | undefined => {
  try {
    const value = JSON.parse(readDraft(key) || 'null');
    if (!value || !validateFulltext('library.prepareFulltext', 'params', value)) return;
    if ((value as { libraryId?: string }).libraryId !== libraryId) return;
    return value as PrepareInput;
  } catch {
    /* An unreadable request stays untouched for diagnosis. */
  }
  return undefined;
};

export interface FulltextSearchProps {
  client: KernelClient;
  libraryId: string;
  scope: string;
  revision: number;
  readable: boolean;
  writable: boolean;
  sourceIds?: readonly string[];
  onOpenResource?: ((material: LibraryAttachment) => void) | undefined;
  onOpenNote?: ((note: LibraryNote, libraryId: string) => void) | undefined;
}

export function FulltextSearch(props: FulltextSearchProps) {
  return <FulltextSearchSession key={`${props.libraryId}:${props.scope}`} {...props} />;
}

function FulltextSearchSession({
  client,
  libraryId,
  scope,
  revision,
  readable,
  writable,
  sourceIds,
  onOpenResource,
  onOpenNote,
}: FulltextSearchProps) {
  const draftStore = draftKey(scope, 'fulltext', libraryId, 'draft');
  const appliedStore = draftKey(scope, 'fulltext', libraryId, 'applied');
  const pendingStore = draftKey(scope, 'fulltext', libraryId, 'prepare-pending');
  const jobStore = draftKey(scope, 'fulltext', libraryId, 'job');
  const ids = orderIds(sourceIds);
  const idsKey = ids.join('\u0000');

  const [form, setForm] = useState<Form>(
    () => readForm(draftStore) ?? { text: '', kinds: [...fulltextKinds], selectedOnly: false },
  );
  const [applied, setApplied] = useState<FulltextDefinition | undefined>(() =>
    readApplied(appliedStore, libraryId),
  );
  const [pending, setPending] = useState<PrepareInput | undefined>(() =>
    readPending(pendingStore, libraryId),
  );
  const [jobId, setJobId] = useState(() => readDraft(jobStore).trim());
  const [job, setJob] = useState<FulltextJob>();
  const [status, setStatus] = useState<StatusPage>();
  const [statusOffset, setStatusOffset] = useState(0);
  const [page, setPage] = useState<SearchPage>();
  const [cursors, setCursors] = useState<(Cursor | undefined)[]>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState<Feedback>();
  const [formError, setFormError] = useState('');
  const [opening, setOpening] = useState('');
  const [openError, setOpenError] = useState<{ key: string; text: string }>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [attachError, setAttachError] = useState<{ key: string; text: string }>();
  const context = useContextContribution();

  const mounted = useRef(true);
  const readableRef = useRef(readable);
  const revisionRef = useRef(revision);
  const statusToken = useRef(0);
  const jobToken = useRef(0);
  const searchToken = useRef(0);
  const openToken = useRef(0);
  const busyRef = useRef('');
  const checkedJob = useRef('');
  readableRef.current = readable;
  revisionRef.current = revision;

  const kindKey = form.kinds.join(',');
  const scopeKey = JSON.stringify([libraryId, revision, kindKey, form.selectedOnly, idsKey]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      statusToken.current += 1;
      jobToken.current += 1;
      searchToken.current += 1;
      openToken.current += 1;
      busyRef.current = '';
    };
  }, []);

  useEffect(() => {
    writeDraft(draftStore, JSON.stringify(form));
  }, [draftStore, form]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Library revision invalidates the shown result page.
  useEffect(() => {
    setPage(undefined);
    setCursors([undefined]);
    setPageIndex(0);
    searchToken.current += 1;
  }, [revision]);

  useEffect(() => {
    if (readable) return;
    setPage(undefined);
    setCursors([undefined]);
    setPageIndex(0);
    searchToken.current += 1;
  }, [readable]);

  const readStatus = useCallback(
    async (silent: boolean) => {
      if (!readableRef.current) return;
      const token = ++statusToken.current;
      const params: FulltextInputs['library.fulltextStatus'] = {
        libraryId,
        kinds: orderKinds(kindKey.split(',')),
        offset: statusOffset,
        limit: PAGE,
        ...(form.selectedOnly && idsKey ? { sourceIds: idsKey.split('\u0000') } : {}),
      };
      if (!validateFulltext('library.fulltextStatus', 'params', params)) {
        if (!silent && mounted.current) setFeedback({ tone: 'error', text: '当前索引范围无效。' });
        return;
      }
      try {
        const value = await client.call('library.fulltextStatus', params);
        if (mounted.current && token === statusToken.current && readableRef.current)
          setStatus(value);
      } catch (reason) {
        if (!silent && mounted.current && token === statusToken.current)
          setFeedback({ tone: 'error', text: messageOf(reason) });
      }
    },
    [client, form.selectedOnly, idsKey, kindKey, libraryId, statusOffset],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: Library revision refreshes the coverage snapshot.
  useEffect(() => {
    if (!readable) {
      statusToken.current += 1;
      setStatus(undefined);
      return;
    }
    void readStatus(false);
  }, [readable, readStatus, scopeKey]);

  const checkJob = useCallback(
    async (requestId: string, silent = false) => {
      if (!readableRef.current) return;
      const token = ++jobToken.current;
      const params = { libraryId, requestId };
      if (!validateFulltext('library.fulltextJob', 'params', params)) {
        if (!silent && mounted.current)
          setFeedback({ tone: 'error', text: '原索引任务范围无效。' });
        return;
      }
      try {
        const value = await client.call('library.fulltextJob', params);
        if (!mounted.current || token !== jobToken.current || !readableRef.current) return;
        if (value.job.libraryId !== libraryId || value.job.requestId !== requestId)
          throw new Error('任务状态与原请求不一致。');
        setJob(value.job);
        setJobId(requestId);
        writeDraft(jobStore, requestId);
        checkedJob.current = requestId;
        if (readPending(pendingStore, libraryId)?.requestId === requestId) {
          writeDraft(pendingStore, '');
          setPending(undefined);
        }
        if (!silent) setFeedback({ tone: 'status', text: '已核对原正文索引任务。' });
      } catch (reason) {
        if (!mounted.current || token !== jobToken.current || !readableRef.current) return;
        if (silent) return;
        if (codeOf(reason) === 'notFound') {
          setFeedback({
            tone: 'status',
            text: '尚未查得原正文索引任务；保留原范围，未自动重新提交准备。',
          });
        } else {
          setFeedback({ tone: 'error', text: messageOf(reason) });
        }
      }
    },
    [client, jobStore, libraryId, pendingStore],
  );

  useEffect(() => {
    if (!readable) {
      checkedJob.current = '';
      return;
    }
    const requestId = pending?.requestId ?? jobId;
    if (!requestId || checkedJob.current === requestId || job?.requestId === requestId) return;
    checkedJob.current = requestId;
    void checkJob(requestId);
  }, [checkJob, job?.requestId, jobId, pending?.requestId, readable]);

  const currentJob =
    status?.job && ACTIVE_JOB.has(status.job.state) ? status.job : (job ?? status?.job);
  const jobActive = !!currentJob && ACTIVE_JOB.has(currentJob.state);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Poll by stable task identity; job objects refresh each tick.
  useEffect(() => {
    if (!readable || !currentJob || !ACTIVE_JOB.has(currentJob.state)) return;
    let stopped = false;
    let timer: number | undefined;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState !== 'hidden')
        await Promise.allSettled([readStatus(true), checkJob(currentJob.requestId, true)]);
      if (!stopped) timer = window.setTimeout(tick, 1000);
    };
    timer = window.setTimeout(tick, 1000);
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [checkJob, currentJob?.requestId, currentJob?.state, readStatus, readable]);

  const runSearch = async (
    definition: FulltextDefinition,
    cursor: Cursor | undefined,
    target: { cursors: (Cursor | undefined)[]; index: number },
  ) => {
    if (!readableRef.current || busyRef.current === 'search') return;
    const params: FulltextInputs['library.searchFulltext'] = {
      libraryId,
      definition,
      limit: PAGE,
      ...(cursor ? { cursor } : {}),
    };
    if (!validateFulltext('library.searchFulltext', 'params', params)) {
      setFeedback({ tone: 'error', text: '正文查询范围无效。' });
      return;
    }
    const token = ++searchToken.current;
    const expectedRevision = revisionRef.current;
    busyRef.current = 'search';
    setBusy('search');
    setFeedback(undefined);
    setAttachError(undefined);
    try {
      const value = await client.call('library.searchFulltext', params);
      if (
        !mounted.current ||
        token !== searchToken.current ||
        revisionRef.current !== expectedRevision ||
        !readableRef.current
      )
        return;
      setPage(value);
      setCursors(target.cursors);
      setPageIndex(target.index);
    } catch (reason) {
      if (!mounted.current || token !== searchToken.current) return;
      const code = codeOf(reason);
      setFeedback({
        tone: 'error',
        text:
          code === 'resourceLimit'
            ? `查询超出容量。${messageOf(reason)} 可缩小论文范围或缩短查找片段。`
            : code === 'contentChanged'
              ? '文献库或正文索引已经变化，请重新查找；原输入保留。'
              : messageOf(reason),
      });
    } finally {
      if (token === searchToken.current) {
        busyRef.current = '';
        if (mounted.current) setBusy('');
      }
    }
  };

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!readable) return;
    const definition: FulltextDefinition = {
      version: 1,
      text: form.text.trim(),
      ...scopeOf(form, ids),
    };
    try {
      checkFulltextDefinition(definition);
      if (
        !validateFulltext('library.searchFulltext', 'params', {
          libraryId,
          definition,
          limit: PAGE,
        })
      )
        throw new Error('正文查询范围无效。');
    } catch (reason) {
      setFormError(messageOf(reason));
      return;
    }
    setFormError('');
    setApplied(definition);
    writeDraft(appliedStore, JSON.stringify(definition));
    void runSearch(definition, undefined, { cursors: [undefined], index: 0 });
  };

  const prepare = async (mode: FulltextJob['mode']) => {
    if (!readable || !writable || busyRef.current || pending || jobActive) return;
    const request: PrepareInput = {
      ...scopeOf(form, ids),
      libraryId,
      requestId: crypto.randomUUID(),
      mode,
    };
    if (!validateFulltext('library.prepareFulltext', 'params', request)) {
      setFeedback({ tone: 'error', text: '当前正文准备范围无效。' });
      return;
    }
    busyRef.current = 'prepare';
    checkedJob.current = request.requestId;
    setBusy('prepare');
    setFeedback(undefined);
    writeDraft(pendingStore, JSON.stringify(request));
    setPending(request);
    try {
      const value = await client.call('library.prepareFulltext', request);
      if (value.libraryId !== libraryId || value.requestId !== request.requestId)
        throw new Error('准备回执与原请求不一致。');
      writeDraft(jobStore, value.requestId);
      setJobId(value.requestId);
      setJob(value);
      checkedJob.current = value.requestId;
      writeDraft(pendingStore, '');
      setPending(undefined);
      setFeedback({ tone: 'status', text: '正文索引任务已受理。' });
    } catch (reason) {
      if (!mounted.current) return;
      setFeedback({ tone: 'error', text: messageOf(reason) });
      if (uncertainPrepare(reason)) {
        setFeedback({
          tone: 'status',
          text: '准备结果尚未确认；保留原范围，请核查原任务，未自动重试。',
        });
      } else {
        writeDraft(pendingStore, '');
        setPending(undefined);
      }
    } finally {
      busyRef.current = '';
      if (mounted.current) setBusy('');
    }
  };

  const cancel = async () => {
    if (!currentJob || !writable || !readable || busyRef.current) return;
    busyRef.current = 'cancel';
    setBusy('cancel');
    try {
      const value = await client.call('library.cancelFulltext', {
        libraryId,
        requestId: currentJob.requestId,
      });
      if (value.libraryId !== libraryId || value.requestId !== currentJob.requestId)
        throw new Error('取消回执与原任务不一致。');
      setJob(value);
      setFeedback({ tone: 'status', text: '已受理取消，等待索引任务实际停止。' });
    } catch (reason) {
      if (mounted.current)
        setFeedback({ tone: 'error', text: `${messageOf(reason)} 原任务已保留。` });
    } finally {
      busyRef.current = '';
      if (mounted.current) setBusy('');
    }
  };

  const openHit = async (hit: FulltextHit) => {
    if (!readable || busyRef.current === 'open') return;
    if (hit.ref.source === 'note' && !onOpenNote) return;
    if (hit.ref.source === 'library' && !onOpenResource) return;
    const token = ++openToken.current;
    const search = searchToken.current;
    busyRef.current = 'open';
    setOpening(hit.key);
    setOpenError(undefined);
    try {
      if (hit.ref.source === 'note') {
        if (hit.ref.libraryId !== libraryId) throw new Error('命中来源不属于当前文献库。');
        const current = await client.call('library.note', {
          libraryId,
          noteId: hit.ref.noteId,
        });
        if (!mounted.current || token !== openToken.current || search !== searchToken.current)
          return;
        if (current.note.id !== hit.objectId || current.basis !== hit.basis)
          throw new Error('笔记内容已变化，请重新查找正文。');
        if (!onOpenNote) throw new Error('当前未配置笔记打开操作。');
        await onOpenNote(current.note, libraryId);
      } else if (hit.ref.source === 'library') {
        if (hit.ref.libraryId !== libraryId) throw new Error('命中来源不属于当前文献库。');
        const current = await client.call('library.attachment', {
          attachmentId: hit.ref.attachmentId,
        });
        if (!mounted.current || token !== openToken.current || search !== searchToken.current)
          return;
        if (
          current.libraryId !== hit.ref.libraryId ||
          current.id !== hit.ref.attachmentId ||
          current.materialVersionId !== hit.ref.materialVersionId
        )
          throw new Error('附件版本已变化，请重新查找正文。');
        if (current.state !== 'available')
          throw new Error(current.error?.message ?? '附件当前不可读取。');
        if (!onOpenResource) throw new Error('当前未配置附件打开操作。');
        await onOpenResource(current);
      } else {
        throw new Error('该正文命中来源不受支持。');
      }
    } catch (reason) {
      if (mounted.current && token === openToken.current && search === searchToken.current)
        setOpenError({ key: hit.key, text: messageOf(reason) });
    } finally {
      if (mounted.current && token === openToken.current) {
        busyRef.current = '';
        setOpening('');
      }
    }
  };

  const toggleKind = (kind: Kind, checked: boolean) =>
    setForm((current) => ({
      ...current,
      kinds: checked
        ? orderKinds([...current.kinds, kind])
        : orderKinds(current.kinds.filter((item) => item !== kind)),
    }));
  const canOpen = (hit: FulltextHit) =>
    hit.ref.source === 'note'
      ? !!onOpenNote
      : hit.ref.source === 'library'
        ? !!onOpenResource
        : false;
  const attached = (hit: FulltextHit) =>
    context.items.some((item) => item.basis === hit.basis && sameResourceRef(item.ref, hit.ref));
  const attach = (hit: FulltextHit) => {
    if (!context.available) return;
    const item: ContextItem = {
      kind: 'resource',
      itemId: crypto.randomUUID(),
      ref: hit.ref,
      basis: hit.basis,
    };
    if (context.appendContextItems([item])) {
      setAttachError(undefined);
      return;
    }
    setAttachError({
      key: hit.key,
      text: context.contextError?.trim() || '附加上下文保存失败，原指令与已有附加项保持不变。',
    });
  };
  const coverage: Coverage | undefined = status?.coverage ?? page?.coverage;
  const obstacles = page ? [...new Set(page.obstacles.map((item) => item.error.message))] : [];
  const pendingScope: Scope = pending
    ? { kinds: pending.kinds, ...(pending.sourceIds ? { sourceIds: pending.sourceIds } : {}) }
    : { kinds: [] };

  return (
    <section className="fulltext-search" aria-label="正文搜索">
      <header className="fulltext-search__intro">
        <h2>正文查找</h2>
        <p>在已保存的库笔记和可解析附件正文中查找字面片段；输入不会自动查询。</p>
      </header>
      {!readable ? (
        <p className="fulltext-search__permission" role="status">
          需先授予文献库读取权限才能查找正文和读取索引状态。
        </p>
      ) : (
        <>
          <form
            className="ui-form fulltext-search__form"
            aria-label="正文搜索条件"
            onSubmit={submitSearch}
          >
            <label>
              正文片段
              <input
                type="search"
                value={form.text}
                maxLength={400}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!!formError || undefined}
                onChange={(event) => {
                  setForm((current) => ({ ...current, text: event.target.value }));
                  setFormError('');
                }}
              />
            </label>
            <fieldset>
              <legend>查找范围</legend>
              <div className="fulltext-search__checks">
                {fulltextKinds.map((kind) => (
                  <label key={kind} className="fulltext-search__check">
                    <input
                      type="checkbox"
                      checked={form.kinds.includes(kind)}
                      disabled={form.kinds.length === 1 && form.kinds.includes(kind)}
                      onChange={(event) => toggleKind(kind, event.target.checked)}
                    />
                    {KIND[kind]}
                  </label>
                ))}
                {ids.length ? (
                  <label className="fulltext-search__check">
                    <input
                      type="checkbox"
                      checked={form.selectedOnly}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          selectedOnly: event.target.checked,
                        }))
                      }
                    />
                    仅所选文献
                  </label>
                ) : null}
              </div>
              {ids.length ? (
                <p className="fulltext-search__meta">当前已选 {ids.length} 篇文献。</p>
              ) : null}
            </fieldset>
            {formError ? (
              <p className="business-error" role="alert">
                {formError}
              </p>
            ) : null}
            <div className="ui-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy === 'search' || !form.text.trim()}
                aria-busy={busy === 'search' || undefined}
              >
                查找正文
              </button>
              {applied && !page ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busy === 'search'}
                  onClick={() =>
                    void runSearch(applied, undefined, { cursors: [undefined], index: 0 })
                  }
                >
                  重新读取已保存范围
                </button>
              ) : null}
            </div>
          </form>

          {feedback ? (
            <p
              className={feedback.tone === 'error' ? 'business-error' : 'fulltext-search__notice'}
              role={feedback.tone === 'error' ? 'alert' : 'status'}
            >
              {feedback.text}
            </p>
          ) : null}

          <section className="fulltext-search__panel" aria-label="正文索引覆盖">
            <div className="fulltext-search__heading">
              <h3>索引与覆盖</h3>
              <span>{coverage ? scopeText(coverage.scope) : '尚未读取'}</span>
            </div>
            {coverage ? (
              <>
                <p className="fulltext-search__meta">
                  上次核对 {shownTime(coverage.lastCheckedAt)}
                </p>
                <p className="fulltext-search__counts">
                  {fulltextStates
                    .map((state) => `${STATE[state]} ${coverage.counts[state]}`)
                    .join(' · ')}
                </p>
                <p className="fulltext-search__note">
                  原文件只在建立索引和核对本页命中时检查；本次没有全量检查所有原文件。
                </p>
              </>
            ) : (
              <p className="empty-hint" role="status">
                正在读取正文索引覆盖…
              </p>
            )}
            {status?.documents.length ? (
              <details
                className="fulltext-search__details"
                open={detailsOpen}
                onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
              >
                <summary>逐项覆盖与失败</summary>
                {detailsOpen ? (
                  <>
                    <ul className="fulltext-search__documents">
                      {status.documents.map((document) => (
                        <DocumentRow key={document.key} document={document} />
                      ))}
                    </ul>
                    <div className="ui-actions">
                      <button
                        type="button"
                        className="icon-btn icon-btn--sm icon-btn--bordered"
                        title="覆盖上一页"
                        aria-label="覆盖上一页"
                        disabled={statusOffset === 0}
                        onClick={() => setStatusOffset((value) => Math.max(0, value - PAGE))}
                      >
                        <IconChevronLeft />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--sm icon-btn--bordered"
                        title="覆盖下一页"
                        aria-label="覆盖下一页"
                        disabled={status.nextOffset === undefined}
                        onClick={() => setStatusOffset(status.nextOffset ?? 0)}
                      >
                        <IconChevronRight />
                      </button>
                    </div>
                  </>
                ) : null}
              </details>
            ) : null}
            <div className="ui-actions">
              <button
                type="button"
                className="btn"
                disabled={!writable || !!busy || !!pending || jobActive}
                aria-busy={busy === 'prepare' || undefined}
                onClick={() => void prepare('refresh')}
              >
                准备正文搜索
              </button>
              <button
                type="button"
                className="btn"
                disabled={!writable || !!busy || !!pending || jobActive}
                aria-busy={busy === 'prepare' || undefined}
                onClick={() => void prepare('rebuild')}
              >
                重建正文索引
              </button>
            </div>
            {!writable ? (
              <p className="fulltext-search__meta">准备、重建与取消需要文献库写入权限。</p>
            ) : null}

            {pending ? (
              <section className="fulltext-search__subsection" aria-label="待核查的正文准备请求">
                <p>
                  <strong>准备请求待确认</strong> · {scopeText(pendingScope)}
                </p>
                <p className="fulltext-search__warning">
                  保留原范围，只核查原任务，不会自动重试准备。
                </p>
                <button
                  type="button"
                  className="btn"
                  disabled={!!busy}
                  aria-busy={busy === 'check' || undefined}
                  onClick={() => {
                    busyRef.current = 'check';
                    setBusy('check');
                    void checkJob(pending.requestId).finally(() => {
                      busyRef.current = '';
                      if (mounted.current) setBusy('');
                    });
                  }}
                >
                  核查正文准备结果
                </button>
              </section>
            ) : null}

            {currentJob ? (
              <section className="fulltext-search__subsection" aria-label="正文索引任务">
                <p>
                  <strong>索引任务</strong> · {JOB[currentJob.state]} · {MODE[currentJob.mode]} ·
                  已处理 {currentJob.processed} 项
                </p>
                <p className="fulltext-search__meta">{scopeText(currentJob.scope)}</p>
                <p className="fulltext-search__note">
                  任务完成只表示本次登记项已处理，不代表所有材料都有完整可检索正文。
                </p>
                {currentJob.error ? (
                  <p className="business-error" role="alert">
                    {currentJob.error.message}
                  </p>
                ) : null}
                <div className="ui-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!!busy}
                    onClick={() => void checkJob(currentJob.requestId)}
                  >
                    核查索引任务
                  </button>
                  {jobActive ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!writable || !!busy || currentJob.state === 'stopping'}
                      aria-busy={busy === 'cancel' || undefined}
                      onClick={() => void cancel()}
                    >
                      {currentJob.state === 'stopping' ? '正在停止' : '取消正文索引任务'}
                    </button>
                  ) : null}
                </div>
              </section>
            ) : null}
          </section>

          {page ? (
            <section className="fulltext-search__results" aria-label="正文查找结果">
              <div className="fulltext-search__heading">
                <h3>查找结果</h3>
                <span>第 {pageIndex + 1} 页</span>
              </div>
              {applied ? (
                <p className="fulltext-search__meta">
                  已应用：“{applied.text}” · {scopeText(applied)}
                </p>
              ) : null}
              {obstacles.length ? (
                <section aria-label="本页正文来源障碍">
                  <p className="fulltext-search__warning">
                    本页有 {obstacles.length} 项来源未能返回当前正文。
                  </p>
                  <ul className="fulltext-search__obstacles">
                    {obstacles.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {page.groups.length ? (
                <div className="fulltext-search__groups">
                  {page.groups.map((group) => (
                    <article className="fulltext-search__group" key={group.key}>
                      <h4>{group.title}</h4>
                      <ol className="fulltext-search__hits">
                        {group.hits.slice(0, 3).map((hit) => {
                          const already = attached(hit);
                          return (
                            <li key={hit.key} className="fulltext-search__hit">
                              <p className="fulltext-search__hit-heading">
                                <span>{KIND[hit.kind]}</span>
                                <span>{hit.title}</span>
                                <span>{positionText(hit.position)}</span>
                              </p>
                              <blockquote>{hit.quote}</blockquote>
                              {openError?.key === hit.key ? (
                                <p className="business-error" role="alert">
                                  {openError.text}
                                </p>
                              ) : null}
                              <div className="fulltext-search__hit-actions">
                                <button
                                  type="button"
                                  className="icon-btn icon-btn--sm icon-btn--bordered"
                                  title="打开当前来源"
                                  aria-label={`打开${KIND[hit.kind]} ${hit.title}`}
                                  aria-busy={opening === hit.key || undefined}
                                  disabled={!canOpen(hit) || !!opening}
                                  onClick={() => void openHit(hit)}
                                >
                                  <IconExternalLink />
                                </button>
                                <button
                                  type="button"
                                  className={`icon-btn icon-btn--sm icon-btn--bordered${already ? ' fulltext-search__attached' : ''}`}
                                  aria-label={`${already ? '已附加' : '附加'}${KIND[hit.kind]} ${hit.title}`}
                                  title={
                                    already
                                      ? '已附加'
                                      : context.available
                                        ? '附加到指令'
                                        : '共同指令当前不可用'
                                  }
                                  disabled={already || !context.available}
                                  onClick={() => attach(hit)}
                                >
                                  <IconPaperclip />
                                </button>
                              </div>
                              {attachError?.key === hit.key ? (
                                <p className="business-error" role="alert">
                                  {context.contextError?.trim() || attachError.text}
                                </p>
                              ) : null}
                            </li>
                          );
                        })}
                      </ol>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="fulltext-search__empty" role="status">
                  <p>
                    {page.coverage.counts.ready === 0
                      ? '当前范围还没有可检索的已准备正文。'
                      : '已准备正文中没有找到这个字面片段。'}
                  </p>
                  <p className="fulltext-search__meta">
                    未命中只表示当前观察到的已准备内容；待准备、部分覆盖、失败与其它覆盖状态见上方索引覆盖。
                  </p>
                </div>
              )}
              <div className="ui-actions">
                <button
                  type="button"
                  className="icon-btn icon-btn--sm icon-btn--bordered"
                  title="正文结果上一页"
                  aria-label="正文结果上一页"
                  disabled={busy === 'search' || pageIndex === 0}
                  onClick={() => {
                    const target = pageIndex - 1;
                    const definition = applied ?? cursors[target]?.definition;
                    if (!definition) return;
                    void runSearch(definition, cursors[target], { cursors, index: target });
                  }}
                >
                  <IconChevronLeft />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--sm icon-btn--bordered"
                  title="正文结果下一页"
                  aria-label="正文结果下一页"
                  disabled={busy === 'search' || !page.nextCursor}
                  onClick={() => {
                    const next = page.nextCursor;
                    if (!next) return;
                    void runSearch(applied ?? next.definition, next, {
                      cursors: [...cursors.slice(0, pageIndex + 1), next],
                      index: pageIndex + 1,
                    });
                  }}
                >
                  <IconChevronRight />
                </button>
              </div>
            </section>
          ) : null}
        </>
      )}
    </section>
  );
}

function DocumentRow({ document }: { document: FulltextDocument }) {
  return (
    <li>
      <p className="fulltext-search__document-heading">
        <span>{document.title}</span>
        <span>{STATE[document.state]}</span>
      </p>
      <p className="fulltext-search__meta">
        {KIND[document.kind]}
        {document.checkedAt ? ` · 上次核对 ${shownTime(document.checkedAt)}` : ''}
      </p>
      {document.error ? (
        <p className="business-error" role="alert">
          {document.error.message}
        </p>
      ) : null}
    </li>
  );
}
