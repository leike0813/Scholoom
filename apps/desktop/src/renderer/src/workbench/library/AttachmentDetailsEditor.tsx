/**
 * 已有附件的显示名称、用途与所属文献更正。
 * 草稿按配置／库／附件保存，保存使用稳定请求身份，结果未知时只核查原请求。
 */
import { type KernelClient, KernelClientError } from '@scholoom/client';
import type { AttachmentEditReceipt, LibraryAttachment, LibrarySource } from '@scholoom/protocol';
import { useEffect, useRef, useState } from 'react';
import { workbenchInstanceId } from '../context-drafts';
import { draftKey, readDraft, subscribeDraft, writeDraft } from '../drafts';

const PAGE = 25;
const NAME_LIMIT = 512;

type Changes = { name: string; purpose: string; sourceId: string | null };

type Pending = {
  requestId: string;
  expectedRevision: number;
  changes: Changes;
  /** 保存时的草稿代次：迟到结果只核对原代次，不覆盖后续输入。 */
  generation: number;
};

type Draft = {
  libraryId: string;
  attachmentId: string;
  generation: number;
  expectedRevision: number;
  name: string;
  purpose: string;
  sourceId: string | null;
  /** 所选目标题录题名。 */
  sourceTitle: string | null;
  /** 当前所属题录题名。 */
  parentTitle: string | null;
  pending?: Pending | undefined;
  error?: string | undefined;
  notice?: string | undefined;
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';

/** 只读取属于当前库与附件的草稿；损坏内容保留在原存储中等待人工核查。 */
const readStored = (key: string, libraryId: string, attachmentId: string): Draft | undefined => {
  try {
    const value = JSON.parse(readDraft(key) || 'null') as Draft | null;
    if (
      value &&
      value.libraryId === libraryId &&
      value.attachmentId === attachmentId &&
      Number.isInteger(value.generation) &&
      Number.isInteger(value.expectedRevision) &&
      typeof value.name === 'string' &&
      typeof value.purpose === 'string' &&
      (value.sourceId === null || typeof value.sourceId === 'string') &&
      (value.sourceTitle === null || typeof value.sourceTitle === 'string') &&
      (value.parentTitle === null || typeof value.parentTitle === 'string')
    )
      return value;
  } catch {
    /* 损坏的草稿不参与编辑，只保留原存储。 */
  }
  return undefined;
};

export function AttachmentDetailsEditor({
  client,
  libraryId,
  attachment,
  enabled,
  readable,
  writable,
  onChanged,
  onNotice,
}: {
  client: KernelClient;
  libraryId: string;
  attachment: LibraryAttachment;
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  onChanged: () => void;
  onNotice?: ((message: string) => void) | undefined;
}) {
  const attachmentId = attachment.id;
  const attachmentName = attachment.name;
  const attachmentPurpose = attachment.purpose;
  const attachmentSourceId = attachment.sourceId;
  const metadataRevision = attachment.metadataRevision;
  const directory = client.getSnapshot().status?.dataDirectory ?? '';

  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const [offsets, setOffsets] = useState<number[]>([0]);
  const [results, setResults] = useState<LibrarySource[]>([]);
  const [nextOffset, setNextOffset] = useState<number | undefined>(undefined);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const keyRef = useRef('');
  const draftRef = useRef<Draft | undefined>(undefined);
  const mounted = useRef(true);
  const searchToken = useRef(0);
  const searchRevision = useRef<number | undefined>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const apply = (next: Draft | undefined, persist = true) => {
    draftRef.current = next;
    if (mounted.current) setDraft(next);
    if (!keyRef.current) return false;
    return writeDraft(keyRef.current, persist && next ? JSON.stringify(next) : '');
  };

  // 草稿按库与附件恢复；没有草稿时以当前附件信息为初始值。
  useEffect(() => {
    if (!libraryId) return;
    const key = draftKey(
      directory,
      workbenchInstanceId(),
      'library',
      libraryId,
      'attachment',
      attachmentId,
    );
    keyRef.current = key;
    const unsubscribe = subscribeDraft(key, () => {
      const latest = readStored(key, libraryId, attachmentId);
      if (latest && active) {
        draftRef.current = latest;
        setDraft(latest);
      }
    });
    const stored = readStored(key, libraryId, attachmentId);
    if (stored) {
      draftRef.current = stored;
      setDraft(stored);
    } else {
      const fresh: Draft = {
        libraryId,
        attachmentId,
        generation: 0,
        expectedRevision: metadataRevision,
        name: attachmentName,
        purpose: attachmentPurpose,
        sourceId: attachmentSourceId,
        sourceTitle: attachmentSourceId === null ? null : '',
        parentTitle: attachmentSourceId === null ? null : '',
      };
      draftRef.current = fresh;
      setDraft(fresh);
    }
    // 只读取当前所属题录题名，不扫描全库；独立附件没有父项可读。
    let active = true;
    if (attachmentSourceId !== null)
      void client.call('library.get', { sourceId: attachmentSourceId }).then(
        (source) => {
          const current = draftRef.current;
          if (!active || !current) return;
          const next = { ...current, parentTitle: source.metadata.title };
          draftRef.current = next;
          setDraft(next);
        },
        () => {
          /* 题名未读取时仍可编辑，保存只提交身份与显示信息。 */
        },
      );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [
    attachmentId,
    attachmentName,
    attachmentPurpose,
    attachmentSourceId,
    client,
    directory,
    libraryId,
    metadataRevision,
  ]);

  const update = (patch: Partial<Draft>) => {
    const current = draftRef.current;
    if (!current) return;
    apply({
      ...current,
      ...patch,
      generation: current.generation + 1,
      error: undefined,
      notice: undefined,
    });
  };

  const runSearch = async (text: string, at: number) => {
    if (!libraryId || !text.trim()) return;
    const token = ++searchToken.current;
    setSearching(true);
    setSearchError('');
    try {
      const result = await client.call('library.search', {
        libraryId,
        definition: { version: 1, quickText: text.trim() },
        offset: at,
        limit: PAGE,
        ...(at > 0 && searchRevision.current !== undefined
          ? { observedLibraryRevision: searchRevision.current }
          : {}),
      });
      if (token !== searchToken.current) return;
      setResults(result.sources);
      setNextOffset(result.nextOffset);
      if (at === 0) searchRevision.current = result.libraryRevision;
    } catch (reason) {
      if (token !== searchToken.current) return;
      setSearchError(messageOf(reason));
      setResults([]);
      setNextOffset(undefined);
    } finally {
      if (token === searchToken.current) setSearching(false);
    }
  };

  /** 明确结果后重新读取当前信息修订，供下一次明确保存使用。 */
  const refreshRevision = async () => {
    try {
      const current = await client.call('library.attachment', { attachmentId });
      const latest = mounted.current
        ? draftRef.current
        : readStored(keyRef.current, libraryId, attachmentId);
      if (!latest || latest.pending) return;
      apply({ ...latest, expectedRevision: current.metadataRevision });
    } catch {
      /* 读取失败时保留原草稿与原修订，等待下一次明确保存。 */
    }
  };

  const settle = async (receipt: AttachmentEditReceipt, request: Pending) => {
    const stored = mounted.current
      ? draftRef.current
      : readStored(keyRef.current, libraryId, attachmentId);
    if (!stored || stored.pending?.requestId !== request.requestId) return;
    if (receipt.state === 'committed') {
      const moved = request.changes.sourceId !== attachmentSourceId;
      const title = stored.sourceTitle || '所选题录';
      const notice = moved
        ? request.changes.sourceId === null
          ? '已设为独立附件，原附件身份与文件保留。'
          : `已挂接到《${title}》，原附件身份与文件保留。`
        : receipt.status === 'unchanged'
          ? '信息与库中一致，未作改动。'
          : '信息已保存。';
      const next: Draft = {
        ...stored,
        expectedRevision: receipt.metadataRevision,
        pending: undefined,
        error: undefined,
        notice,
      };
      if (stored.generation !== request.generation) {
        // 保存后继续编辑时保留后续输入，只推进基础修订。
        apply({ ...next, notice: `${notice} 之后的编辑尚未保存。` });
      } else {
        // 本次保存即当前输入：以保存内容为准并清除草稿。
        apply({
          ...next,
          name: request.changes.name,
          purpose: request.changes.purpose,
          sourceId: request.changes.sourceId,
        });
        writeDraft(keyRef.current, '');
      }
      onNotice?.(notice);
      onChanged();
      return;
    }
    apply({ ...stored, pending: undefined, error: receipt.error.message, notice: undefined });
    await refreshRevision();
  };

  const save = async () => {
    const current = draftRef.current;
    if (!current || !libraryId || busy || current.pending || !writable) return;
    const name = current.name.trim();
    const purpose = current.purpose.trim();
    if (!name) {
      apply({ ...current, error: '显示名称不能为空。' });
      return;
    }
    if (name.length > NAME_LIMIT) {
      apply({ ...current, error: `显示名称不超过 ${NAME_LIMIT} 字符。` });
      return;
    }
    if (!purpose) {
      apply({ ...current, error: '用途不能为空。' });
      return;
    }
    const request: Pending = {
      requestId: crypto.randomUUID(),
      expectedRevision: current.expectedRevision,
      changes: { name, purpose, sourceId: current.sourceId },
      generation: current.generation,
    };
    if (!apply({ ...current, pending: request, error: undefined, notice: undefined })) {
      apply({ ...current, error: '无法持久保存草稿，本次保存尚未发送。' });
      return;
    }
    setBusy(true);
    try {
      const receipt = await client.call('library.editAttachment', {
        libraryId,
        requestId: request.requestId,
        attachmentId,
        expectedRevision: request.expectedRevision,
        changes: request.changes,
      });
      await settle(receipt, request);
    } catch (reason) {
      const latest = mounted.current
        ? draftRef.current
        : readStored(keyRef.current, libraryId, attachmentId);
      if (!latest || latest.pending?.requestId !== request.requestId) return;
      if (
        !(reason instanceof KernelClientError) ||
        ['outcomeUnknown', 'protocolIncompatible'].includes(reason.code)
      ) {
        // 结果未明：保留原请求与草稿，不另起保存。
        apply({ ...latest, error: '保存结果未明，原请求已保留，请核查保存结果。' });
      } else {
        apply({ ...latest, pending: undefined, error: messageOf(reason) });
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const check = async () => {
    const current = draftRef.current;
    const pending = current?.pending;
    if (!pending || !libraryId || checking) return;
    setChecking(true);
    try {
      const result = await client.call('library.attachmentEditResult', {
        libraryId,
        requestId: pending.requestId,
      });
      if (result.outcome.state === 'notFound') {
        const latest = readStored(keyRef.current, libraryId, attachmentId) ?? current;
        if (latest?.pending?.requestId === pending.requestId)
          apply({ ...latest, error: '尚未查到原请求结果；保留原保存，请继续核查。' });
        return;
      }
      await settle(result.outcome, pending);
    } catch (reason) {
      const latest = mounted.current
        ? draftRef.current
        : readStored(keyRef.current, libraryId, attachmentId);
      if (latest?.pending?.requestId === pending.requestId)
        apply({ ...latest, error: `核查未完成：${messageOf(reason)}` });
    } finally {
      if (mounted.current) setChecking(false);
    }
  };

  const pending = draft?.pending;
  const currentTitle =
    draft?.parentTitle === null ? '独立附件' : draft?.parentTitle || '归属未读取';
  const targetTitle =
    draft?.sourceId === null
      ? '独立附件'
      : draft?.sourceTitle || (draft?.sourceId === attachmentSourceId ? currentTitle : '目标题录');
  const placement = `当前归属：${currentTitle} · 目标：${targetTitle}`;
  const summary = `将保存：显示名称《${draft?.name.trim() ?? ''}》 · 用途《${draft?.purpose.trim() ?? ''}》 · ${
    draft?.sourceId === null ? '保存为独立附件' : `所属文献《${targetTitle}》`
  }`;
  return (
    <fieldset className="ui-form">
      <legend>附件信息</legend>
      <label>
        显示名称
        <input
          aria-label="显示名称"
          disabled={!draft}
          maxLength={NAME_LIMIT}
          value={draft?.name ?? ''}
          onChange={(event) => update({ name: event.target.value })}
        />
      </label>
      <label>
        用途
        <input
          aria-label="用途"
          disabled={!draft}
          value={draft?.purpose ?? ''}
          onChange={(event) => update({ purpose: event.target.value })}
        />
      </label>
      {libraryId ? null : <p className="empty-hint">正在读取库身份…</p>}
      <p className="empty-hint">{placement}</p>
      <div className="file-view-controls">
        <button
          type="button"
          className="btn"
          aria-pressed={draft?.sourceId === null}
          disabled={!draft}
          onClick={() => update({ sourceId: null, sourceTitle: null })}
        >
          设为独立附件
        </button>
      </div>
      <label>
        查找目标文献
        <input
          aria-label="查找目标文献"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="file-view-controls">
        <button
          type="button"
          className="btn"
          disabled={!readable || searching || !query.trim()}
          onClick={() => {
            const text = query.trim();
            setApplied(text);
            setOffsets([0]);
            searchRevision.current = undefined;
            void runSearch(text, 0);
          }}
        >
          查找目标文献
        </button>
        <button
          type="button"
          className="btn"
          disabled={!readable || offsets.length < 2}
          onClick={() => {
            const stack = offsets.slice(0, -1);
            setOffsets(stack);
            void runSearch(applied, stack.at(-1) ?? 0);
          }}
        >
          上一页目标文献
        </button>
        <button
          type="button"
          className="btn"
          disabled={!readable || nextOffset === undefined}
          onClick={() => {
            if (nextOffset === undefined) return;
            setOffsets([...offsets, nextOffset]);
            void runSearch(applied, nextOffset);
          }}
        >
          下一页目标文献
        </button>
      </div>
      {searchError ? (
        <p className="business-error" role="alert">
          {searchError}
        </p>
      ) : null}
      {results.length ? (
        <ul>
          {results.map((source) => (
            <li key={source.id}>
              <button
                type="button"
                className="btn"
                aria-label={`选择目标文献 ${source.metadata.title}`}
                onClick={() => update({ sourceId: source.id, sourceTitle: source.metadata.title })}
              >
                {source.metadata.title}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="empty-hint">{summary}</p>
      {draft?.error ? (
        <p className="business-error" role="alert">
          {draft.error}
        </p>
      ) : null}
      {draft?.notice ? (
        <p role="status" aria-label="附件信息保存结果">
          {draft.notice}
        </p>
      ) : null}
      <div className="file-view-controls">
        <button
          type="button"
          className="btn"
          disabled={!enabled || !writable || busy || !!pending || !draft}
          onClick={() => void save()}
        >
          保存附件信息
        </button>
        {pending ? (
          <button
            type="button"
            className="btn"
            disabled={!enabled || checking}
            onClick={() => void check()}
          >
            核查保存
          </button>
        ) : null}
        <button
          type="button"
          className="btn"
          disabled={!enabled || !readable}
          onClick={() => void refreshRevision()}
        >
          重新读取当前信息
        </button>
      </div>
      {!writable ? <p className="empty-hint">需先授权库写入。</p> : null}
    </fieldset>
  );
}
