import type { KernelClient } from '@scholoom/client';
import {
  type TrashInputs,
  type TrashReceipt,
  type TrashTarget,
  validateTrash,
} from '@scholoom/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { draftKey, readDraft, writeDraft } from '../drafts';
import { Dialog } from '../shell/dialog';
import { IconRestore, IconTrash } from '../shell/icons';
import { ConfirmAction } from '../shell/menu';

type TrashChange = TrashInputs['library.changeTrash'];
type TrashActionKind = TrashChange['action'];
type SavedRequest = { input?: TrashChange; damaged: boolean };
type Notice = {
  tone: 'error' | 'success' | 'waiting';
  text: string;
  restart?: boolean;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const matchesTarget = (left: TrashTarget, right: TrashTarget) =>
  left.kind === right.kind && left.id === right.id;

const isRequestFor = (
  value: unknown,
  libraryId: string,
  target: TrashTarget,
  action: TrashActionKind,
): value is TrashChange =>
  validateTrash('library.changeTrash', 'params', value) &&
  value.libraryId === libraryId &&
  value.action === action &&
  matchesTarget(value.target, target);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : '操作结果未确认。');

/** Library and object scope survives a kernel restart within the same configuration. */
const requestKey = (
  client: KernelClient,
  libraryId: string,
  target: TrashTarget,
  action: TrashActionKind,
) => {
  const status = client.getSnapshot().status;
  return draftKey(
    status?.dataDirectory,
    'library-trash',
    libraryId,
    target.kind,
    target.id,
    action,
  );
};

const readRequest = (
  key: string,
  libraryId: string,
  target: TrashTarget,
  action: TrashActionKind,
): SavedRequest => {
  const text = readDraft(key);
  if (!text) return { damaged: false };
  try {
    const value: unknown = JSON.parse(text);
    const input = isRecord(value) ? value.input : undefined;
    if (!isRequestFor(input, libraryId, target, action)) return { damaged: true };
    return { input, damaged: false };
  } catch {
    return { damaged: true };
  }
};

const clearRequest = (key: string) => writeDraft(key, '');

const notifyChanged = (onChanged: (() => void) | undefined) => {
  try {
    onChanged?.();
  } catch (error) {
    reportError(error);
  }
};

const kindLabel: Record<TrashTarget['kind'], string> = {
  source: '题录',
  attachment: '附件',
  note: '笔记',
  analysis: '分析成果',
  collection: '集合',
};

const subjectOf = (target: TrashTarget, title: string) =>
  title.trim() || `当前${kindLabel[target.kind]}`;

const descriptionFor = (
  action: TrashActionKind,
  target: TrashTarget,
  title: string,
  deleteItems = false,
): string => {
  const subject = subjectOf(target, title);
  if (target.kind === 'collection') {
    if (action === 'trash')
      return deleteItems
        ? `确认将集合“${subject}”及其后代集合移到回收站，并回收树内活动成员题录？即使题录还属于其他集合也会被回收；恢复集合不会自动恢复这些题录。`
        : `确认将集合“${subject}”及其后代集合移到回收站？集合树和成员关系会保留，成员题录、附件及材料仍可用，可从回收站恢复。`;
    if (action === 'restore')
      return `确认恢复集合“${subject}”及其后代集合？原身份、层级及成员归属会恢复；此前已回收的题录不会自动恢复。`;
    return `确认永久删除集合“${subject}”及其后代集合？集合及当前成员关联会清理；成员题录、附件、笔记、分析成果、其他集合及删除历史保持，已有备份可能仍含原内容。`;
  }
  if (target.kind === 'note' || target.kind === 'analysis')
    return action === 'trash'
      ? `确认将${kindLabel[target.kind]}“${subject}”移到回收站？正文及修订会保留以供恢复。`
      : action === 'restore'
        ? `确认恢复${kindLabel[target.kind]}“${subject}”？`
        : `确认永久删除${kindLabel[target.kind]}“${subject}”？当前库中的正文及修订会清除；已有备份可能仍含原内容。`;
  if (action === 'trash')
    return target.kind === 'source'
      ? `确认将“${subject}”移到回收站？该题录、附件、子笔记及分析成果将不可读；恢复题录不会自动恢复此前单独回收的附件、笔记或分析成果。`
      : `确认将附件“${subject}”移到回收站？附件将暂时不可读，可从回收站恢复；外链原文件不受影响。`;
  if (action === 'restore')
    return target.kind === 'source'
      ? `确认恢复“${subject}”？此前单独移到回收站的附件、笔记或分析成果仍保留在回收站。`
      : `确认恢复附件“${subject}”？外链原文件保持原位置。`;
  return target.kind === 'source'
    ? `确认永久删除“${subject}”？当前库中的题录、附件、子笔记、分析正文及其修订和托管文件将清除；外链原文件与已有备份保持，旧备份可能仍含原内容。`
    : `确认永久删除附件“${subject}”？只清理当前库附件及托管文件；外链原文件与已有备份保持，旧备份可能仍含原内容。`;
};

const triggerLabel = (action: TrashActionKind) =>
  action === 'trash' ? '移到回收站' : action === 'restore' ? '恢复' : '永久删除';
const confirmLabel = (action: TrashActionKind) =>
  action === 'trash' ? '确认移到回收站' : action === 'restore' ? '确认恢复' : '确认永久删除';
const successText = (action: TrashActionKind, target: TrashTarget, deleteItems: boolean) =>
  target.kind === 'collection'
    ? action === 'trash'
      ? deleteItems
        ? '集合树及所选成员题录已移到回收站。'
        : '集合树已移到回收站，成员题录保持可用。'
      : action === 'restore'
        ? '集合树已恢复；已回收的题录不会自动恢复。'
        : '集合树及成员关联已永久删除；题录和文件保持。'
    : action === 'trash'
      ? '已移到回收站，可从回收站恢复。'
      : action === 'restore'
        ? '已恢复。'
        : '已永久删除。';

function useLiveRef() {
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  return live;
}

function TrashAction({
  client,
  libraryId,
  target,
  revision,
  title,
  writable,
  onChanged,
  action,
  defaultConfirming = false,
  onPrepare,
}: {
  client: KernelClient;
  libraryId: string;
  target: TrashTarget;
  revision: number | undefined;
  title: string;
  writable: boolean;
  onChanged?: (() => void) | undefined;
  action: TrashActionKind;
  defaultConfirming?: boolean;
  onPrepare?: (() => void) | undefined;
}) {
  const key = requestKey(client, libraryId, target, action);
  const [saved, setSaved] = useState<SavedRequest>(() =>
    readRequest(key, libraryId, target, action),
  );
  const [confirming, setConfirming] = useState(defaultConfirming && !saved.damaged && !saved.input);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [libraryRevision, setLibraryRevision] = useState<number>();
  const [deleteItems, setDeleteItems] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const live = useLiveRef();
  const subject = subjectOf(target, title);
  const cancelConfirmation = useCallback(() => {
    setConfirming(false);
    setDeleteItems(false);
    setLibraryRevision(undefined);
    requestAnimationFrame(() => trigger.current?.focus());
  }, []);

  const settle = (input: TrashChange, receipt: TrashReceipt) => {
    if (
      receipt.libraryId !== libraryId ||
      receipt.requestId !== input.requestId ||
      (receipt.state !== 'rejected' && !matchesTarget(receipt.record.target, target))
    ) {
      setNotice({
        tone: 'error',
        text: '回收结果与原请求不匹配；原请求已保留，请核查。',
      });
      return;
    }
    if (receipt.state === 'committed') {
      clearRequest(key);
      setSaved({ damaged: false });
      setConfirming(false);
      setDeleteItems(false);
      setLibraryRevision(undefined);
      setNotice({ tone: 'success', text: successText(action, target, input.deleteItems === true) });
      notifyChanged(onChanged);
      return;
    }
    if (receipt.state === 'rejected') {
      clearRequest(key);
      setSaved({ damaged: false });
      setConfirming(false);
      setDeleteItems(false);
      setLibraryRevision(undefined);
      setNotice({
        tone: 'error',
        text: receipt.error.message || '操作被拒绝，请核对当前对象后重新开始。',
        restart: true,
      });
      notifyChanged(onChanged);
      return;
    }
    setSaved({ input, damaged: false });
    setConfirming(false);
    setDeleteItems(false);
    setLibraryRevision(undefined);
    setNotice({
      tone: 'waiting',
      text: receipt.error?.message
        ? `${receipt.error.message} 请求结果仍未确认，原请求已保留。`
        : '请求已受理，结果尚待确认；原请求已保留。',
    });
    notifyChanged(onChanged);
  };

  const submit = async (input: TrashChange) => {
    setBusy(true);
    try {
      const receipt = await client.call('library.changeTrash', input);
      if (live.current) settle(input, receipt);
    } catch (error) {
      if (live.current)
        setNotice({
          tone: 'waiting',
          text: `${messageOf(error)} 原请求已保留，请核查回收结果。`,
        });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const prepareCollection = async () => {
    setBusy(true);
    setNotice(undefined);
    setLibraryRevision(undefined);
    try {
      const status = await client.call('library.status', {});
      if (!live.current) return;
      if (status.id !== libraryId)
        throw new Error('当前文献库与集合不属于同一库，请重新读取集合。');
      if (!status.read) throw new Error('当前文献库不可读取。');
      if (!status.write) throw new Error('当前没有文献库写入权限，未创建回收请求。');
      setLibraryRevision(status.revision);
      setConfirming(true);
    } catch (error) {
      if (live.current) setNotice({ tone: 'error', text: messageOf(error) });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const start = () => {
    if (
      busy ||
      !writable ||
      saved.damaged ||
      (target.kind === 'collection' && revision === undefined)
    )
      return;
    setNotice(undefined);
    setDeleteItems(false);
    if (onPrepare) onPrepare();
    else if (target.kind === 'collection') void prepareCollection();
    else setConfirming(true);
  };

  const confirm = () => {
    if (!writable) {
      setConfirming(false);
      setNotice({ tone: 'error', text: '当前没有文献库写入权限，未提交回收请求。' });
      return;
    }
    if (busy) return;
    if (revision === undefined) {
      setConfirming(false);
      setNotice({ tone: 'error', text: '集合状态尚未读取，未提交回收请求。' });
      return;
    }
    const base: TrashChange = {
      libraryId,
      requestId: crypto.randomUUID(),
      target,
      expectedRevision: revision,
      action,
    };
    if (target.kind === 'collection' && libraryRevision === undefined) {
      setConfirming(false);
      setNotice({ tone: 'error', text: '文献库范围尚未冻结，未提交回收请求。' });
      return;
    }
    const input: TrashChange =
      target.kind === 'collection'
        ? {
            ...base,
            expectedLibraryRevision: libraryRevision as number,
            ...(action === 'trash' ? { deleteItems } : {}),
          }
        : base;
    const previous = readDraft(key);
    if (!writeDraft(key, JSON.stringify({ input }))) {
      writeDraft(key, previous);
      setNotice({
        tone: 'error',
        text: '无法持久保存原请求，本次回收尚未发送；当前确认选择已保留。',
      });
      return;
    }
    setSaved({ input, damaged: false });
    setConfirming(false);
    setNotice({ tone: 'waiting', text: '正在提交回收请求…' });
    void submit(input);
  };

  const query = async () => {
    const input = saved.input;
    if (!input || busy) return;
    setBusy(true);
    setNotice({ tone: 'waiting', text: '正在核查回收结果…' });
    try {
      const result = await client.call('library.trashResult', {
        libraryId,
        requestId: input.requestId,
      });
      if (!live.current) return;
      if (result.libraryId !== libraryId || result.outcome.requestId !== input.requestId) {
        setNotice({
          tone: 'error',
          text: '核查结果与原请求不匹配；原请求已保留，请继续核查。',
        });
        return;
      }
      if (
        result.request &&
        (!isRequestFor(result.request, libraryId, target, action) ||
          result.request.requestId !== input.requestId)
      ) {
        setNotice({
          tone: 'error',
          text: '核查结果携带的原请求参数不一致；原请求已保留，请继续核查。',
        });
        return;
      }
      const recovered = result.request ?? input;
      if (result.request) {
        writeDraft(key, JSON.stringify({ input: recovered }));
        setSaved({ input: recovered, damaged: false });
      }
      if (result.outcome.state === 'notFound') {
        setNotice({
          tone: 'waiting',
          text: '尚未查到确定结果；原请求已保留，请继续核查。',
        });
        return;
      }
      settle(recovered, result.outcome);
    } catch (error) {
      if (live.current)
        setNotice({
          tone: 'waiting',
          text: `${messageOf(error)} 原请求已保留，请继续核查。`,
        });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const collectionTrash = target.kind === 'collection' && action === 'trash';
  const confirmationDescription = collectionTrash ? (
    <>
      {descriptionFor(action, target, title, deleteItems)}
      <br />
      <label>
        <input
          type="checkbox"
          checked={deleteItems}
          disabled={!writable || busy}
          onChange={(event) => setDeleteItems(event.target.checked)}
        />
        同时回收集合树内的题录
      </label>
    </>
  ) : (
    descriptionFor(action, target, title)
  );

  return (
    <div>
      {saved.damaged ? (
        <p className="business-error" role="alert">
          回收操作草稿无法核对，原草稿已保留；请检查草稿后再操作。
        </p>
      ) : saved.input ? (
        <div className="ui-actions">
          <span role="status">回收请求待核查。</span>
          <button
            type="button"
            className="btn"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => void query()}
          >
            {busy ? '正在核查…' : '核查回收结果'}
          </button>
        </div>
      ) : notice?.tone === 'success' ? null : (
        <>
          <div className="ui-actions">
            <button
              type="button"
              className={`icon-btn icon-btn--sm ${action === 'purge' ? 'icon-btn--danger' : 'icon-btn--bordered'}`}
              title={notice?.restart ? '重新开始' : triggerLabel(action)}
              aria-label={`${notice?.restart ? '重新开始' : triggerLabel(action)} ${subject}`}
              ref={trigger}
              disabled={
                !writable ||
                busy ||
                confirming ||
                (target.kind === 'collection' && revision === undefined)
              }
              onClick={start}
            >
              {action === 'restore' ? <IconRestore /> : <IconTrash />}
            </button>
            {!writable ? <span className="empty-hint">需先授权库写入。</span> : null}
            {target.kind === 'collection' && revision === undefined ? (
              <span className="empty-hint">集合状态尚未读取，暂不能创建回收请求。</span>
            ) : null}
          </div>
          {confirming && target.kind === 'collection' ? (
            <Dialog title={`${triggerLabel(action)}：${subject}`} onClose={cancelConfirmation}>
              <ConfirmAction
                description={confirmationDescription}
                confirmLabel={confirmLabel(action)}
                busy={busy || !writable}
                onConfirm={confirm}
                onCancel={cancelConfirmation}
              />
              {notice?.tone === 'error' ? (
                <p className="business-error" role="alert">
                  {notice.text}
                </p>
              ) : null}
            </Dialog>
          ) : confirming ? (
            <ConfirmAction
              description={confirmationDescription}
              confirmLabel={confirmLabel(action)}
              busy={busy || !writable}
              onConfirm={confirm}
              onCancel={cancelConfirmation}
            />
          ) : null}
        </>
      )}
      {notice && !(confirming && target.kind === 'collection') ? (
        <p
          className={notice.tone === 'error' ? 'business-error' : ''}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}

export function TrashActions({
  client,
  libraryId,
  target,
  revision,
  title,
  writable,
  onChanged,
}: {
  client: KernelClient;
  libraryId: string;
  target: TrashTarget;
  revision: number | undefined;
  title: string;
  writable: boolean;
  onChanged?: (() => void) | undefined;
}) {
  return (
    <TrashAction
      key={`${requestKey(client, libraryId, target, 'trash')}:${revision ?? 'pending'}`}
      client={client}
      libraryId={libraryId}
      target={target}
      revision={revision}
      title={title}
      writable={writable}
      onChanged={onChanged}
      action="trash"
    />
  );
}

/** Attachment trash resolves the current delete revision only when the user opens confirmation. */
export function AttachmentTrashActions({
  client,
  target,
  title,
  writable,
  onChanged,
}: {
  client: KernelClient;
  target: TrashTarget;
  title: string;
  writable: boolean;
  onChanged?: (() => void) | undefined;
}) {
  const [prepared, setPrepared] = useState<{
    libraryId: string;
    revision: number;
    confirming: boolean;
    version: number;
  }>();
  const preparedVersion = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useLiveRef();

  // biome-ignore lint/correctness/useExhaustiveDependencies: these props invalidate the prepared revision.
  useEffect(() => {
    setPrepared(undefined);
    setError('');
  }, [client, target.kind, target.id, title, writable]);

  const begin = async () => {
    if (busy || !writable) return;
    const version = ++preparedVersion.current;
    setPrepared(undefined);
    setBusy(true);
    setError('');
    try {
      const status = await client.call('library.status', {});
      if (!live.current) return;
      if (!status.read) throw new Error('当前文献库不可读取。');
      if (!status.write) throw new Error('当前没有文献库写入权限，未创建回收请求。');
      const key = requestKey(client, status.id, target, 'trash');
      const saved = readRequest(key, status.id, target, 'trash');
      if (saved.damaged || saved.input) {
        setPrepared({ libraryId: status.id, revision: 0, confirming: false, version });
        return;
      }
      const history = await client.call('library.trashHistory', {
        libraryId: status.id,
        target,
        offset: 0,
        limit: 1,
      });
      if (!live.current) return;
      setPrepared({
        libraryId: status.id,
        revision: history.records[0]?.revision ?? 0,
        confirming: true,
        version,
      });
    } catch (reason) {
      if (live.current) setError(messageOf(reason));
    } finally {
      if (live.current) setBusy(false);
    }
  };

  if (prepared)
    return (
      <TrashAction
        key={`${requestKey(client, prepared.libraryId, target, 'trash')}:${prepared.revision}:${prepared.version}`}
        client={client}
        libraryId={prepared.libraryId}
        target={target}
        revision={prepared.revision}
        title={title}
        writable={writable}
        onChanged={onChanged}
        action="trash"
        defaultConfirming={prepared.confirming}
        onPrepare={() => void begin()}
      />
    );

  return (
    <div>
      <div className="ui-actions">
        <button
          type="button"
          className="btn"
          aria-label={`移到回收站 ${subjectOf(target, title)}`}
          disabled={!writable || busy}
          aria-busy={busy || undefined}
          onClick={() => void begin()}
        >
          {busy ? '正在核对…' : '移到回收站'}
        </button>
        {!writable ? <span className="empty-hint">需先授权库写入。</span> : null}
      </div>
      {error ? (
        <p className="business-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TrashRecordAction({
  client,
  libraryId,
  target,
  revision,
  title,
  writable,
  onChanged,
  action,
}: {
  client: KernelClient;
  libraryId: string;
  target: TrashTarget;
  revision: number;
  title: string;
  writable: boolean;
  onChanged?: (() => void) | undefined;
  action: 'restore' | 'purge';
}) {
  return (
    <TrashAction
      key={`${requestKey(client, libraryId, target, action)}:${revision}`}
      client={client}
      libraryId={libraryId}
      target={target}
      revision={revision}
      title={title}
      writable={writable}
      onChanged={onChanged}
      action={action}
    />
  );
}

/** Same-library purge resumes only with exact input; a verified backup copy may start a new request. */
export function PurgePendingAction({
  client,
  libraryId,
  target,
  revision,
  title,
  requestId,
  writable,
  onChanged,
}: {
  client: KernelClient;
  libraryId: string;
  target: TrashTarget;
  revision: number;
  title: string;
  requestId: string;
  writable: boolean;
  onChanged?: (() => void) | undefined;
}) {
  const key = requestKey(client, libraryId, target, 'purge');
  const [saved, setSaved] = useState<SavedRequest>(() =>
    readRequest(key, libraryId, target, 'purge'),
  );
  const [busy, setBusy] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [activeRequestId, setActiveRequestId] = useState(requestId);
  const [copyPending, setCopyPending] = useState(false);
  const [confirmCopy, setConfirmCopy] = useState(false);
  const [notice, setNotice] = useState<Notice>(() =>
    saved.input?.requestId === requestId
      ? {
          tone: 'waiting',
          text: '永久删除请求尚待确认。先核查结果，确认未完成后仍可继续原请求。',
        }
      : { tone: 'waiting', text: '永久删除请求尚待确认，请先核查结果。' },
  );
  const live = useLiveRef();
  const canContinue = saved.input?.requestId === activeRequestId;

  const settle = (
    receipt: TrashReceipt,
    expectedRequestId = activeRequestId,
    clearSaved = canContinue,
  ) => {
    if (
      receipt.requestId !== expectedRequestId ||
      (receipt.state !== 'rejected' && !matchesTarget(receipt.record.target, target))
    ) {
      setNotice({
        tone: 'error',
        text: '核查结果与原请求不匹配；原请求已保留，请继续核查。',
      });
      return;
    }
    if (receipt.state === 'pending' && receipt.libraryId !== libraryId) {
      setCopyPending(true);
      setNotice({
        tone: 'waiting',
        text: '该删除请求属于来源库；来源库和已有备份不变，当前副本可创建自己的请求继续。',
      });
      return;
    }
    if (receipt.libraryId !== libraryId) {
      setNotice({
        tone: 'error',
        text: '该删除请求属于来源库，不能用于当前库对象。',
      });
      return;
    }
    setCopyPending(false);
    setConfirmCopy(false);
    if (receipt.state === 'pending') {
      setNotice({
        tone: 'waiting',
        text: receipt.error?.message
          ? `${receipt.error.message} 永久删除仍待确认。`
          : '永久删除仍待确认；可按原请求核查或继续。',
      });
      return;
    }
    if (clearSaved) {
      clearRequest(key);
      setSaved({ damaged: false });
    }
    setTerminal(true);
    setNotice(
      receipt.state === 'committed'
        ? { tone: 'success', text: '永久删除已完成。' }
        : {
            tone: 'error',
            text: receipt.error.message || '永久删除未完成，请核对回收站。',
          },
    );
    notifyChanged(onChanged);
  };

  const query = async () => {
    if (busy) return;
    setBusy(true);
    setCopyPending(false);
    setConfirmCopy(false);
    setNotice({ tone: 'waiting', text: '正在核查永久删除结果…' });
    try {
      const result = await client.call('library.trashResult', {
        libraryId,
        requestId: activeRequestId,
      });
      if (
        live.current &&
        result.outcome.state === 'pending' &&
        result.request &&
        isRequestFor(result.request, libraryId, target, 'purge') &&
        result.request.requestId === activeRequestId
      ) {
        writeDraft(key, JSON.stringify({ input: result.request }));
        setSaved({ input: result.request, damaged: false });
      }
      if (!live.current) return;
      if (result.libraryId !== libraryId || result.outcome.requestId !== activeRequestId) {
        setNotice({
          tone: 'error',
          text: '核查结果与原请求不匹配；请重新读取回收站后再操作。',
        });
        return;
      }
      if (result.outcome.state === 'notFound') {
        setNotice({
          tone: 'waiting',
          text: '尚未查到确定结果；请继续核查回收结果。',
        });
        return;
      }
      settle(result.outcome);
    } catch (error) {
      if (live.current)
        setNotice({
          tone: 'waiting',
          text: `${messageOf(error)} 请继续核查回收结果。`,
        });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const resume = async () => {
    if (!canContinue || !saved.input || !writable || busy) return;
    setBusy(true);
    try {
      const receipt = await client.call('library.changeTrash', saved.input);
      if (live.current) settle(receipt);
    } catch (error) {
      if (live.current)
        setNotice({
          tone: 'waiting',
          text: `${messageOf(error)} 原请求已保留，请继续核查。`,
        });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const continueCopy = async () => {
    if (!copyPending || (saved.input && !canContinue) || !writable || busy) return;
    const input: TrashChange = {
      libraryId,
      requestId: crypto.randomUUID(),
      target,
      expectedRevision: revision,
      action: 'purge',
    };
    writeDraft(key, JSON.stringify({ input }));
    setSaved({ input, damaged: false });
    setActiveRequestId(input.requestId);
    setCopyPending(false);
    setConfirmCopy(false);
    setBusy(true);
    setNotice({ tone: 'waiting', text: '正在当前副本继续永久删除…' });
    try {
      const receipt = await client.call('library.changeTrash', input);
      if (live.current) {
        settle(receipt, input.requestId, true);
        if (receipt.state === 'pending') notifyChanged(onChanged);
      }
    } catch (error) {
      if (live.current)
        setNotice({
          tone: 'waiting',
          text: `${messageOf(error)} 原请求已保留，请继续核查。`,
        });
    } finally {
      if (live.current) setBusy(false);
    }
  };

  return (
    <div>
      <div className="ui-actions">
        <button
          type="button"
          className="btn"
          disabled={busy || terminal}
          aria-busy={busy || undefined}
          onClick={() => void query()}
        >
          {busy ? '正在核查…' : '核查回收结果'}
        </button>
        {canContinue && !copyPending && writable ? (
          <button
            type="button"
            className="btn"
            disabled={busy || terminal}
            onClick={() => void resume()}
          >
            继续原请求
          </button>
        ) : null}
        {copyPending && (!saved.input || canContinue) ? (
          <button
            type="button"
            className="btn"
            disabled={!writable || busy || terminal}
            onClick={() => setConfirmCopy(true)}
          >
            在当前副本继续永久删除
          </button>
        ) : null}
        {canContinue && !copyPending && !writable ? (
          <span className="empty-hint">当前不可写入，只能核查已有请求。</span>
        ) : null}
        {copyPending && !writable ? (
          <span className="empty-hint">需先授权当前库写入才能继续。</span>
        ) : null}
      </div>
      {confirmCopy ? (
        <ConfirmAction
          description={`确认在此备份副本中继续永久删除“${subjectOf(target, title)}”？将为当前副本创建独立删除请求；外链原文件与已有备份保持，旧备份可能仍含原内容。`}
          confirmLabel="确认在当前副本继续"
          busy={busy || !writable}
          onConfirm={continueCopy}
          onCancel={() => setConfirmCopy(false)}
        />
      ) : null}
      {saved.damaged ? (
        <p className="business-error" role="alert">
          永久删除草稿无法核对，原草稿已保留；当前只能核查已有结果。
        </p>
      ) : saved.input && !canContinue ? (
        <p className="empty-hint">
          找不到与当前删除请求一致的原始参数，只能核查结果，不会推测并重放请求。
        </p>
      ) : !saved.input && !copyPending ? (
        <p className="empty-hint">缺少本地原请求参数；当前只核查结果，不会自动重建请求。</p>
      ) : null}
      <p
        className={notice.tone === 'error' ? 'business-error' : ''}
        role={notice.tone === 'error' ? 'alert' : 'status'}
      >
        {notice.text}
      </p>
    </div>
  );
}
