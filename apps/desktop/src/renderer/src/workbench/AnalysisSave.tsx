import type { Run } from '@scholoom/protocol';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  type AnalysisSaveDraft,
  type AnalysisSavePort,
  type AnalysisSaveResult,
  type AnalysisTarget,
  analysisSaveKey,
  type PendingAnalysisSave,
  pendingAnalysisKey,
  pendingAnalysisSaves,
  readAnalysisSaveDraft,
  releaseAnalysisSave,
  retainAnalysisSave,
  writeAnalysisSaveDraft,
} from './analysis-save';
import { workbenchInstanceId } from './context-drafts';
import { subscribeDraft } from './drafts';
import { Dialog } from './shell/dialog';

export function PendingAnalysisSaves({ port }: { port: AnalysisSavePort }) {
  const index = pendingAnalysisKey(port, workbenchInstanceId());
  const [, refresh] = useState(0);
  useEffect(() => subscribeDraft(index, () => refresh((value) => value + 1)), [index]);
  let items: PendingAnalysisSave[];
  try {
    items = pendingAnalysisSaves(index);
  } catch (reason) {
    return <p role="alert">{reason instanceof Error ? reason.message : '无法读取保存请求。'}</p>;
  }
  return (
    <>
      {items
        .filter((item) => item.id !== port.currentRunId)
        .map((item) => (
          <AnalysisSave key={item.key} port={port} recovery={item} />
        ))}
    </>
  );
}

export function AnalysisSave({
  run,
  port,
  recovery,
}: {
  run?: Run;
  port: AnalysisSavePort;
  recovery?: PendingAnalysisSave;
}) {
  const subject = recovery ?? {
    id: run!.id,
    sessionId: run!.sessionId,
    libraryId: run!.graph?.libraryId,
  };
  const key = recovery?.key ?? analysisSaveKey(port, run!, workbenchInstanceId());
  const index = pendingAnalysisKey(port, workbenchInstanceId());
  const [open, setOpen] = useState(false);
  const settled = useRef(false);
  const close = useCallback(() => {
    setOpen(false);
    if (settled.current) releaseAnalysisSave(index, key);
  }, [index, key]);
  const [draft, setDraft] = useState<AnalysisSaveDraft>({ question: '' });
  const [target, setTarget] = useState<AnalysisTarget>();
  const [result, setResult] = useState<AnalysisSaveResult>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fieldId = useId();
  // biome-ignore lint/correctness/useExhaustiveDependencies: opening reloads one frozen object's request; live port updates must not reset its form.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError('');
    setTarget(undefined);
    let stored: AnalysisSaveDraft;
    try {
      stored = readAnalysisSaveDraft(key, port, subject);
      setDraft(stored);
    } catch (reason) {
      setError(String(reason instanceof Error ? reason.message : reason));
      return;
    }
    if (stored.input) {
      setTarget({
        title: stored.title!,
        mode: stored.mode!,
        invocationId: stored.input.invocationId,
      });
      if (!result) setNotice('已保留原保存请求，请核查保存结果。');
      return;
    }
    setNotice('正在核查目标文献和原分析成果…');
    if (!run) {
      setNotice('原请求已结束，请通过原研究成果或自然对话重新核验。');
      return;
    }
    void port.prepare(run).then(
      (value) => {
        if (active) {
          setTarget(value);
          setNotice('');
        }
      },
      (reason) => {
        if (active) {
          setError(reason instanceof Error ? reason.message : '无法核查原分析。');
          setNotice('');
        }
      },
    );
    return () => {
      active = false;
    };
  }, [open, key]);

  const store = (value: AnalysisSaveDraft) => {
    const persisted = writeAnalysisSaveDraft(key, value);
    setDraft(value);
    if (!persisted) throw new Error('无法持久保存请求草稿，请恢复本机存储后重试；本次尚未发送。');
  };
  const perform = async (action: 'save' | 'check') => {
    if (pending.current || !target) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let input = draft.input;
      if (!input) {
        if (action !== 'save' || !run) return;
        input = {
          projectId: port.projectId,
          sessionId: port.sessionId,
          originSessionId: run.sessionId,
          invocationId: target.invocationId,
          runId: run.id,
          libraryId: run.graph!.libraryId!,
          requestId: crypto.randomUUID(),
          analysisId: crypto.randomUUID(),
          expectedRevision: 0,
          purpose: draft.question.trim()
            ? { kind: 'question', question: draft.question.trim() }
            : { kind: 'general' },
        };
        store({ ...draft, input, title: target.title, mode: target.mode });
      }
      if (action === 'check') {
        const receipt = await port.receipt(input);
        setResult((previous) => ({
          library: receipt,
          adoption: previous?.adoption ?? {
            operationId: input.requestId,
            path: '',
            state: 'notAttempted',
          },
        }));
      } else {
        if (
          !writeAnalysisSaveDraft(key, { ...draft, input, title: target.title, mode: target.mode })
        )
          throw new Error('无法持久保存原请求，本次尚未发送。');
        retainAnalysisSave(index, {
          ...subject,
          libraryId: input.libraryId,
          key,
          title: target.title,
        });
        const value = await port.accept(input);
        setResult(value);
        settled.current =
          value.library.state === 'committed' && value.adoption.state === 'confirmed';
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存结果未确认。');
      setNotice('原请求已保留。若已发送，请先核查保存结果。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const saved = result?.library.state === 'committed';
  return (
    <>
      <button
        className="btn"
        type="button"
        onClick={() => setOpen(true)}
        disabled={!!run && run.state !== 'completed'}
      >
        {recovery ? `核查文献库保存 · ${recovery.title}` : '保存到文献库'}
      </button>
      {saved ? (
        <span role="status">
          {' '}
          文献库已保存
          {result.adoption.state === 'confirmed' ? ' · 项目采用已记录' : ' · 项目采用待核查'}
        </span>
      ) : null}
      {open ? (
        <Dialog title="保存到文献库" onClose={close}>
          <form
            className="ui-form"
            aria-busy={busy || undefined}
            onSubmit={(event) => {
              event.preventDefault();
              void perform('save');
            }}
          >
            {target ? (
              <p>
                目标文献：{target.title} · {target.mode === 'full' ? '完整分析' : '仅评分'}
              </p>
            ) : null}
            <p>保存整份已完成分析，不重新分析。项目采用记录单独保存。</p>
            <label htmlFor={fieldId}>项目采用用途（可选）</label>
            <textarea
              id={fieldId}
              maxLength={4096}
              value={draft.question}
              readOnly={!!draft.input}
              disabled={busy}
              aria-describedby={`${fieldId}-help`}
              onChange={(event) => {
                const next = { question: event.target.value };
                setDraft(next);
                writeAnalysisSaveDraft(key, next);
              }}
            />
            <p id={`${fieldId}-help`}>留空保存为通用成果；采用用途不改变原分析内容。</p>
            {notice ? <p role="status">{notice}</p> : null}
            {error ? <p role="alert">{error}</p> : null}
            {result ? (
              <div role="status">
                <p>
                  文献库：
                  {
                    {
                      committed: '已保存',
                      prepared: '准备结果待核查',
                      rejected: '保存被拒绝',
                      unknown: '结果未知',
                      notFound: '尚未查到提交',
                    }[result.library.state]
                  }
                </p>
                {'error' in result.library && result.library.error ? (
                  <p>{result.library.error.message}</p>
                ) : null}
                <p>
                  项目采用：
                  {
                    {
                      confirmed: '已记录',
                      failed: '记录失败，库成果保留',
                      unknown: '结果未知，库成果保留',
                      notAttempted: '尚未确认',
                    }[result.adoption.state]
                  }
                </p>
                {result.adoption.error ? <p>{result.adoption.error.message}</p> : null}
              </div>
            ) : null}
            <div className="ui-actions">
              {!saved || result.adoption.state !== 'confirmed' ? (
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={
                    !target ||
                    busy ||
                    result?.library.state === 'prepared' ||
                    result?.library.state === 'rejected'
                  }
                >
                  {busy
                    ? '正在处理…'
                    : saved
                      ? '补全项目采用记录'
                      : draft.input
                        ? '按原请求补交'
                        : '确认保存'}
                </button>
              ) : null}
              {draft.input ? (
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => void perform('check')}
                >
                  核查保存结果
                </button>
              ) : null}
              {result?.library.state === 'rejected' ? (
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    store({ question: draft.question });
                    releaseAnalysisSave(index, key);
                    setResult(undefined);
                    setTarget(undefined);
                    setNotice('已放弃被拒绝的请求。重新打开后核验原成果。');
                    close();
                  }}
                >
                  放弃已拒绝请求
                </button>
              ) : null}
              <button className="btn" type="button" onClick={close}>
                关闭
              </button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}
