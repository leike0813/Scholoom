import type { KernelClient } from '@scholoom/client';
import { useLibraryRead } from '@scholoom/library-ui/workbench';
import type { AnalysisSourceStatus, AnalysisSummary, ResourceRef } from '@scholoom/protocol';
import { useEffect, useId, useRef, useState } from 'react';
import { analysisRoleLabels, modeLabels } from '../analysis-labels';

type AnalysisRef = Extract<ResourceRef, { source: 'analysis' }>;
type OpenAnalysis = (ref: AnalysisRef, stillCurrent: () => boolean) => Promise<void>;

const sourceLabels = {
  available: '原文可用',
  missing: '原文缺失',
  changed: '原文已变化',
  unavailable: '原文暂不可用',
  deleted: '原文已删除',
  differentLibrary: '原文所属文献库已变化',
} satisfies Record<AnalysisSourceStatus['state'], string>;

function AnalysisItem({
  client,
  libraryId,
  summary,
  tick,
  onOpenAnalysis,
}: {
  client: KernelClient;
  libraryId: string;
  summary: AnalysisSummary;
  tick: number;
  onOpenAnalysis?: OpenAnalysis | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const title =
    summary.purpose.kind === 'general' ? '通用分析' : `采用用途：${summary.purpose.question}`;
  return (
    <li>
      <p style={{ overflowWrap: 'anywhere' }}>{title}</p>
      <div className="file-view-controls">
        <button
          type="button"
          className="btn"
          aria-label={`${expanded ? '收起' : '查看'}${title}`}
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? '收起成果' : '查看成果'}
        </button>
        <span>{modeLabels[summary.mode]}</span>
        <time dateTime={summary.updatedAt}>{new Date(summary.updatedAt).toLocaleString()}</time>
      </div>
      <div id={detailsId} hidden={!expanded}>
        {expanded ? (
          <AnalysisContents
            client={client}
            libraryId={libraryId}
            summary={summary}
            tick={tick}
            onOpenAnalysis={onOpenAnalysis}
          />
        ) : null}
      </div>
    </li>
  );
}

function AnalysisContents({
  client,
  libraryId,
  summary,
  tick,
  onOpenAnalysis,
}: {
  client: KernelClient;
  libraryId: string;
  summary: AnalysisSummary;
  tick: number;
  onOpenAnalysis?: OpenAnalysis | undefined;
}) {
  const [reload, setReload] = useState(0);
  const [opening, setOpening] = useState<AnalysisRef['role']>();
  const [openError, setOpenError] = useState('');
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const detail = useLibraryRead(
    `analysis:${libraryId}:${summary.id}:${summary.revision}`,
    () =>
      client.call('library.analysis', {
        libraryId,
        analysisId: summary.id,
        revision: summary.revision,
      }),
    tick + reload,
  );
  const open = async (role: AnalysisRef['role']) => {
    if (!onOpenAnalysis || opening) return;
    setOpening(role);
    setOpenError('');
    try {
      await onOpenAnalysis(
        {
          source: 'analysis',
          libraryId,
          analysisId: summary.id,
          revision: summary.revision,
          role,
        },
        () => active.current,
      );
    } catch (reason) {
      setOpenError(reason instanceof Error ? reason.message : '打开分析正文失败，请重试。');
    } finally {
      setOpening(undefined);
    }
  };
  return (
    <>
      {detail.error ? (
        <div>
          <p className="business-error" role="alert">
            {detail.error}
          </p>
          <button type="button" className="btn" onClick={() => setReload((value) => value + 1)}>
            重新读取成果
          </button>
        </div>
      ) : !detail.value ? (
        <p role="status">正在读取成果信息…</p>
      ) : (
        <>
          <p role="status" aria-label="分析来源状态">
            {sourceLabels[detail.value.sourceStatus.state]}
            {detail.value.sourceStatus.state !== 'available'
              ? '；已保存的分析正文可独立查看。'
              : ''}
          </p>
          <ul>
            {detail.value.analysis.contents.map(({ role }) => (
              <li key={role}>
                {analysisRoleLabels[role]}{' '}
                {onOpenAnalysis ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={!!opening}
                    aria-busy={opening === role}
                    aria-label={`打开${analysisRoleLabels[role]}`}
                    onClick={() => void open(role)}
                  >
                    打开
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      {openError ? (
        <p className="business-error" role="alert">
          {openError}
        </p>
      ) : null}
    </>
  );
}

export function AnalysesSection({
  client,
  libraryId,
  sourceId,
  enabled,
  readable,
  tick,
  onOpenAnalysis,
}: {
  client: KernelClient;
  libraryId: string;
  sourceId: string;
  enabled: boolean;
  readable: boolean;
  tick: number;
  onOpenAnalysis?: OpenAnalysis | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const [offsets, setOffsets] = useState([0]);
  const [reload, setReload] = useState(0);
  const contentsId = useId();
  const offset = offsets.at(-1) ?? 0;
  const active = expanded && enabled && readable;
  const list = useLibraryRead(
    `analyses:${libraryId}:${sourceId}:${active}:${offset}`,
    active
      ? () => client.call('library.analyses', { libraryId, sourceId, limit: 25, offset })
      : undefined,
    tick + reload,
  );
  return (
    <section className="catalog-section" id="section-analyses" aria-label="分析成果">
      <div className="catalog-section-header">
        <button
          type="button"
          className="btn"
          aria-expanded={expanded}
          aria-controls={contentsId}
          onClick={() => setExpanded((value) => !value)}
        >
          分析成果
        </button>
      </div>
      <div id={contentsId} hidden={!expanded}>
        {!enabled ? (
          <p className="empty-hint">连接文献库后可查看分析成果。</p>
        ) : !readable ? (
          <p className="empty-hint">需先授权库读取。</p>
        ) : null}
        {active ? (
          <>
            {list.error ? (
              <p className="business-error" role="alert">
                {list.error}
              </p>
            ) : !list.value ? (
              <p role="status">正在读取分析成果…</p>
            ) : !list.value.analyses.length ? (
              <p className="empty-hint">该文献还没有已保存的分析成果。</p>
            ) : null}
            <ul>
              {(list.value?.analyses ?? []).map((summary) => (
                <AnalysisItem
                  key={`${summary.id}:${summary.revision}`}
                  client={client}
                  libraryId={libraryId}
                  summary={summary}
                  tick={tick + reload}
                  onOpenAnalysis={onOpenAnalysis}
                />
              ))}
            </ul>
            <div className="file-view-controls">
              <button type="button" className="btn" onClick={() => setReload((value) => value + 1)}>
                刷新分析成果
              </button>
              <button
                type="button"
                className="btn"
                disabled={offsets.length < 2}
                onClick={() => setOffsets((current) => current.slice(0, -1))}
              >
                上一页分析成果
              </button>
              <button
                type="button"
                className="btn"
                disabled={list.value?.nextOffset === undefined}
                onClick={() => {
                  const next = list.value?.nextOffset;
                  if (next !== undefined) setOffsets((current) => [...current, next]);
                }}
              >
                下一页分析成果
              </button>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
