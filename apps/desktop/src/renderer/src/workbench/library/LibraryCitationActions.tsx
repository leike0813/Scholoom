import { type KernelClient, KernelClientError } from '@scholoom/client';
import type { LibraryInputs, LibrarySource } from '@scholoom/protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { draftKey, readDraft, subscribeDraft, writeDraft } from '../drafts';
import { Dialog } from '../shell/dialog';
import { IconQuote } from '../shell/icons';

const STYLE_LIMIT = 262144;
const OUTPUT_LIMIT_LABEL = '256KiB';
const OUTPUT_EXTENSION = {
  csljson: 'json',
  bibtex: 'bib',
  ris: 'ris',
  citation: 'txt',
  bibliography: 'txt',
} as const;

type OutputFormat = keyof typeof OUTPUT_EXTENSION;
type SelectionItem = { sourceId: string; revision: number };
type KeyPending = {
  libraryId: string;
  requestId: string;
  sourceId: string;
  revision: number;
  value: string;
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
const definiteCommitFailure = (error: unknown) =>
  error instanceof KernelClientError &&
  ['invalidRequest', 'permissionDenied', 'contentChanged', 'notFound', 'tooLarge'].includes(
    error.code,
  );
const keyPendingKey = (scope: string, sourceId: string) =>
  draftKey(scope, 'citation-key-pending', sourceId);
const readKeyPending = (scope: string, libraryId: string, sourceId: string) => {
  try {
    const value = JSON.parse(readDraft(keyPendingKey(scope, sourceId)) || 'null');
    if (
      value &&
      value.libraryId === libraryId &&
      value.sourceId === sourceId &&
      typeof value.requestId === 'string' &&
      Number.isInteger(value.revision) &&
      typeof value.value === 'string'
    )
      return value as KeyPending;
  } catch {
    /* An unreadable pending request remains only readable through its original storage. */
  }
  return undefined;
};

export function LibraryCitationActions({
  client,
  scope,
  libraryId,
  selection,
  sources,
  enabled,
  readable,
  writable,
  onChanged,
}: {
  client: KernelClient;
  scope: string;
  libraryId: string;
  selection: readonly SelectionItem[];
  sources: readonly LibrarySource[];
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<OutputFormat>('citation');
  const [language, setLanguage] = useState('');
  const [style, setStyle] = useState('');
  const [styleName, setStyleName] = useState('');
  const [styleVersion, setStyleVersion] = useState(0);
  const [output, setOutput] = useState<{
    identity: string;
    text: string;
    warnings: string[];
  }>();
  const [outputError, setOutputError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [keyRecord, setKeyRecord] = useState<{
    sourceId: string;
    revision: number;
    value: string | null;
  }>();
  const [keyDraft, setKeyDraft] = useState('');
  const [keyPending, setKeyPending] = useState<KeyPending>();
  const [keyError, setKeyError] = useState('');
  const [keyNotice, setKeyNotice] = useState('');
  const [keyBusy, setKeyBusy] = useState('');
  const outputRequest = useRef(0);
  const styleRead = useRef(0);
  const keyRead = useRef(0);
  const url = useRef('');

  const single = selection.length === 1 ? selection[0] : undefined;
  const singleSourceId = single?.sourceId ?? '';
  const singleRevision = single?.revision ?? 0;
  const selectionIdentity = JSON.stringify(selection);
  const identity = JSON.stringify([
    libraryId,
    enabled,
    readable,
    selectionIdentity,
    format,
    language,
    styleVersion,
  ]);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const currentSourceId = useRef('');
  currentSourceId.current = singleSourceId;
  const pending = keyPending?.sourceId === singleSourceId ? keyPending : undefined;
  const keyFresh = keyRecord?.sourceId === singleSourceId && keyRecord.revision === singleRevision;
  const needsStyle = format === 'citation' || format === 'bibliography';
  const ready =
    enabled && readable && selection.length > 0 && (!needsStyle || (!!style && !!language.trim()));
  const visibleOutput = output?.identity === identity ? output : undefined;
  const keyRequestBusy = !!pending && keyBusy === pending.requestId;

  const close = useCallback(() => setOpen(false), []);
  const releaseUrl = useCallback(() => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = '';
  }, []);

  useEffect(
    () => () => {
      releaseUrl();
    },
    [releaseUrl],
  );

  useEffect(() => {
    outputRequest.current += 1;
    setOutput((current) => (current?.identity === identity ? current : undefined));
    setOutputError('');
    setFeedback('');
    setBusy(false);
  }, [identity]);

  useEffect(() => {
    const sync = () =>
      setKeyPending(singleSourceId ? readKeyPending(scope, libraryId, singleSourceId) : undefined);
    sync();
    return subscribeDraft(keyPendingKey(scope, singleSourceId), sync);
  }, [libraryId, scope, singleSourceId]);

  useEffect(() => {
    const token = ++keyRead.current;
    if (!open || !enabled || !readable || !singleSourceId) {
      setKeyRecord(undefined);
      setKeyError('');
      setKeyNotice('');
      return;
    }
    setKeyRecord(undefined);
    setKeyError('');
    setKeyNotice('');
    void client.call('library.record', { libraryId, sourceId: singleSourceId }).then(
      (record) => {
        if (
          token !== keyRead.current ||
          record.sourceId !== singleSourceId ||
          record.revision < singleRevision
        )
          return;
        setKeyRecord({
          sourceId: record.sourceId,
          revision: record.revision,
          value: record.citationKey?.value ?? null,
        });
        setKeyDraft(record.citationKey?.value ?? '');
      },
      (reason: unknown) => {
        if (token === keyRead.current) setKeyError(messageOf(reason));
      },
    );
    return () => {
      keyRead.current += 1;
    };
  }, [client, enabled, libraryId, open, readable, singleSourceId, singleRevision]);

  const readStyle = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const token = ++styleRead.current;
    outputRequest.current += 1;
    setStyle('');
    setStyleName('');
    setStyleVersion((value) => value + 1);
    setOutput(undefined);
    setOutputError('');
    if (file.size > STYLE_LIMIT) {
      setOutputError(`CSL 样式文件超过 ${OUTPUT_LIMIT_LABEL} 上限。`);
      return;
    }
    try {
      const text = await file.text();
      if (token !== styleRead.current) return;
      if (bytesOf(text) > STYLE_LIMIT)
        throw new Error(`CSL 样式文件超过 ${OUTPUT_LIMIT_LABEL} 上限。`);
      setStyle(text);
      setStyleName(file.name);
    } catch (reason) {
      if (token === styleRead.current) setOutputError(messageOf(reason));
    }
  };

  const generate = async () => {
    if (!ready || busy) return;
    const submitted = currentIdentity.current;
    const token = ++outputRequest.current;
    const request: LibraryInputs['library.format'] = {
      libraryId,
      selection: [...selection],
      format,
      ...(needsStyle ? { style, language: language.trim() } : {}),
    };
    setOutput(undefined);
    setOutputError('');
    setFeedback('');
    setBusy(true);
    releaseUrl();
    try {
      const result = await client.call('library.format', request);
      if (token !== outputRequest.current || submitted !== currentIdentity.current) return;
      setOutput({ identity: submitted, text: result.text, warnings: [...result.warnings] });
    } catch (reason) {
      if (token === outputRequest.current && submitted === currentIdentity.current)
        setOutputError(messageOf(reason));
    } finally {
      if (token === outputRequest.current) setBusy(false);
    }
  };

  const copy = async () => {
    if (!visibleOutput) return;
    try {
      await navigator.clipboard.writeText(visibleOutput.text);
      setFeedback('已复制纯文本。');
    } catch {
      setFeedback('复制失败，请手动选择输出复制。');
    }
  };

  const download = () => {
    if (!visibleOutput) return;
    releaseUrl();
    url.current = URL.createObjectURL(
      new Blob([visibleOutput.text], { type: 'text/plain;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url.current;
    link.download = `scholoom-${format}.${OUTPUT_EXTENSION[format]}`;
    link.click();
    setFeedback('已开始下载纯文本。');
  };

  const finishKey = (
    request: KeyPending,
    receipt: { state: 'committed' | 'rejected'; error?: { message: string } },
  ) => {
    const stored = readKeyPending(scope, libraryId, request.sourceId);
    if (stored?.requestId !== request.requestId) return;
    writeDraft(keyPendingKey(scope, request.sourceId), '');
    if (receipt.state === 'committed') onChanged();
    if (currentSourceId.current !== request.sourceId) return;
    setKeyPending((current) => (current?.requestId === request.requestId ? undefined : current));
    if (receipt.state === 'rejected') {
      setKeyError(receipt.error?.message ?? '正式引用键被拒绝。');
      setKeyNotice('原输入已保留，请核对当前题录后重试。');
      return;
    }
    setKeyError('');
    setKeyNotice('正式引用键已保存。');
  };

  const reconcileKey = async (request: KeyPending) => {
    try {
      const receipt = await client.call('library.commitResult', {
        libraryId,
        requestId: request.requestId,
      });
      if (receipt.state === 'notFound') {
        if (currentSourceId.current === request.sourceId)
          setKeyError('尚未查到确定结果；保留原提交，请继续核查。');
        return;
      }
      if (receipt.requestId === request.requestId) finishKey(request, receipt);
    } catch (reason) {
      if (currentSourceId.current === request.sourceId)
        setKeyError(`提交结果未确认：${messageOf(reason)}`);
    }
  };

  const saveKey = async () => {
    if (!keyFresh || !keyRecord || !writable || pending || !keyDraft.trim()) return;
    const request: KeyPending = {
      libraryId,
      requestId: crypto.randomUUID(),
      sourceId: keyRecord.sourceId,
      revision: keyRecord.revision,
      value: keyDraft,
    };
    writeDraft(keyPendingKey(scope, request.sourceId), JSON.stringify(request));
    setKeyPending(request);
    setKeyBusy(request.requestId);
    setKeyError('');
    setKeyNotice('正在提交正式引用键…');
    try {
      const receipt = await client.call('library.commitRecords', {
        libraryId,
        requestId: request.requestId,
        changes: [
          {
            sourceId: request.sourceId,
            revision: request.revision,
            key: { value: request.value, intent: 'explicit', pinned: true },
          },
        ],
      });
      finishKey(request, receipt);
    } catch (reason) {
      if (definiteCommitFailure(reason)) {
        const stored = readKeyPending(scope, libraryId, request.sourceId);
        if (stored?.requestId === request.requestId)
          writeDraft(keyPendingKey(scope, request.sourceId), '');
        if (currentSourceId.current === request.sourceId) {
          setKeyPending((current) =>
            current?.requestId === request.requestId ? undefined : current,
          );
          setKeyError(messageOf(reason));
          setKeyNotice('原输入已保留，请核对当前题录后重试。');
        }
      } else {
        if (currentSourceId.current === request.sourceId) setKeyError(messageOf(reason));
        await reconcileKey(request);
      }
    } finally {
      setKeyBusy((current) => (current === request.requestId ? '' : current));
    }
  };

  const queryKey = async () => {
    if (!pending || keyBusy === pending.requestId) return;
    setKeyBusy(pending.requestId);
    setKeyError('');
    await reconcileKey(pending);
    setKeyBusy((current) => (current === pending.requestId ? '' : current));
  };

  const titleOf = (sourceId: string) =>
    sources.find((source) => source.id === sourceId)?.metadata.title ?? '题录未读取';

  return (
    <>
      <button
        type="button"
        className="icon-btn icon-btn--sm icon-btn--bordered"
        title="引用与导出"
        aria-label="引用与导出"
        disabled={!enabled || !readable || !selection.length}
        onClick={() => setOpen(true)}
      >
        <IconQuote />
      </button>
      {open ? (
        <Dialog title="引用与导出" onClose={close}>
          <div className="ui-form" style={{ overflowWrap: 'anywhere' }}>
            {!readable ? <p role="alert">需先授权库读取。</p> : null}
            <p role="status" aria-label="当前所选题录">
              当前已选 {selection.length} 项
              {selection.map((item) => ` · ${titleOf(item.sourceId)}`).join('')}
            </p>

            {single ? (
              <fieldset disabled={!enabled || !readable}>
                <legend>正式引用键</legend>
                {keyError ? (
                  <p className="business-error" role="alert">
                    {keyError}
                  </p>
                ) : null}
                {keyNotice ? <p role="status">{keyNotice}</p> : null}
                {pending ? (
                  <div>
                    <p role="status">正式引用键提交结果未知；请核查原请求，不重新提交。</p>
                    <p>待核查键：{pending.value}</p>
                    <button
                      type="button"
                      className="btn"
                      disabled={keyRequestBusy}
                      onClick={() => void queryKey()}
                    >
                      核查原键提交
                    </button>
                  </div>
                ) : null}
                {keyFresh ? (
                  <>
                    <p>
                      {keyRecord.value ? `当前键：${keyRecord.value}` : '当前题录没有正式引用键。'}
                    </p>
                    <label>
                      正式引用键
                      <input
                        aria-label="正式引用键"
                        maxLength={1024}
                        value={keyDraft}
                        disabled={!!pending}
                        onChange={(event) => setKeyDraft(event.target.value)}
                      />
                    </label>
                    <div className="file-view-controls">
                      <button
                        type="button"
                        className="btn"
                        disabled={!writable || !keyDraft.trim() || !!pending || keyRequestBusy}
                        onClick={() => void saveKey()}
                      >
                        保存正式引用键
                      </button>
                    </div>
                  </>
                ) : keyError ? null : (
                  <p className="empty-hint">正在读取正式引用键…</p>
                )}
              </fieldset>
            ) : null}

            <label>
              输出用途
              <select
                aria-label="输出用途"
                value={format}
                onChange={(event) => {
                  outputRequest.current += 1;
                  setFormat(event.target.value as OutputFormat);
                }}
              >
                <option value="citation">引用</option>
                <option value="bibliography">书目</option>
                <option value="csljson">CSL JSON</option>
                <option value="bibtex">BibTeX</option>
                <option value="ris">RIS</option>
              </select>
            </label>

            {needsStyle ? (
              <>
                <label>
                  本机 CSL 样式
                  <input
                    type="file"
                    accept=".csl,application/xml,text/xml"
                    aria-label="选择 CSL 样式文件"
                    onChange={(event) => void readStyle(event.currentTarget)}
                  />
                </label>
                {styleName ? <p>已读取 {styleName}</p> : null}
                <label>
                  引用语言
                  <input
                    aria-label="引用语言"
                    placeholder="zh-CN"
                    maxLength={64}
                    value={language}
                    onChange={(event) => {
                      outputRequest.current += 1;
                      setLanguage(event.target.value);
                    }}
                  />
                </label>
              </>
            ) : null}

            {outputError ? (
              <p className="business-error" role="alert">
                {outputError}
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!ready || busy}
              onClick={() => void generate()}
            >
              {busy ? '正在生成…' : '生成引用或书目'}
            </button>

            {visibleOutput ? (
              <>
                <label>
                  纯文本输出
                  <textarea
                    className="composer-input"
                    aria-label="引用与导出输出"
                    rows={10}
                    readOnly
                    spellCheck={false}
                    value={visibleOutput.text}
                  />
                </label>
                <div className="file-view-controls">
                  <button type="button" className="btn" onClick={() => void copy()}>
                    复制纯文本
                  </button>
                  <button type="button" className="btn" onClick={download}>
                    下载输出
                  </button>
                </div>
                {feedback ? (
                  <p role="status" aria-label="输出操作结果">
                    {feedback}
                  </p>
                ) : null}
                {visibleOutput.warnings.length ? (
                  <section aria-label="格式警告">
                    <p>转换报告了以下格式损失：</p>
                    <ul>
                      {visibleOutput.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
