import type { LibraryBatch, LibraryStatus } from '@scholoom/protocol/library';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AttachmentsPanel } from './AttachmentsPanel.js';
import type { LibraryAttachmentTarget } from './attachment-resource.js';
import { CatalogIngest } from './CatalogIngest.js';
import { CatalogItemList } from './CatalogItemList.js';
import { CatalogLookup } from './CatalogLookup.js';
import { useCatalogDetail, useCatalogNavigation, useCatalogPage } from './catalog-page.js';
import { useDownloadFeedback } from './download-feedback.js';
import {
  createLibraryDrafts,
  draftKey,
  type LibraryDrafts,
  useCatalogSelection,
} from './drafts.js';
import { useLibraryStatus } from './library-status.js';
import { MetadataEditor } from './MetadataEditor.js';
import type { LibraryChannel } from './ports.js';
import { useLibraryRead } from './useLibraryRead.js';

export interface LibraryViewProps {
  channel: LibraryChannel;
  /** Stable and distinct for each independently editable window or mount. */
  instanceScope: string;
  drafts?: LibraryDrafts;
  enabled?: boolean;
  theme?: 'light' | 'dark';
  render?: (state: LibraryViewState) => ReactNode;
  /** 宿主打开当前绑定库中来源一致的附件。 */
  onOpenAttachment?: ((target: LibraryAttachmentTarget) => void | Promise<void>) | undefined;
}

interface LibraryViewState {
  scope: string;
  drafts: LibraryDrafts;
  status: { value: LibraryStatus; error: string };
  revision: number;
  refresh: () => void;
  enabled: boolean;
  onOpenAttachment?: (target: LibraryAttachmentTarget) => void | Promise<void>;
}

function browserDrafts() {
  try {
    return createLibraryDrafts(window.localStorage);
  } catch {
    return createLibraryDrafts();
  }
}

export function LibraryView({
  channel,
  instanceScope,
  enabled = true,
  theme,
  drafts,
  render,
  onOpenAttachment,
}: LibraryViewProps) {
  const [localDrafts] = useState(() => drafts ?? browserDrafts());
  const { status, revision, refresh } = useLibraryStatus(channel, enabled);
  if (!status.value)
    return (
      <section
        className={render ? 'library-tab' : 'scholoom-library-ui'}
        data-theme={theme}
        aria-label="文献库"
      >
        <p role={status.error ? 'alert' : 'status'}>{status.error || '正在读取文献库…'}</p>
      </section>
    );
  const scope = render
    ? draftKey(instanceScope, status.value.id)
    : JSON.stringify([instanceScope, status.value.id]);
  const state = {
    scope,
    drafts: drafts ?? localDrafts,
    status: { value: status.value, error: status.error },
    revision,
    refresh,
    enabled,
    ...(onOpenAttachment ? { onOpenAttachment } : {}),
  };
  if (render) return render(state);
  return <EmbeddedLibrary key={scope} {...state} channel={channel} theme={theme} />;
}

function EmbeddedLibrary({
  channel,
  scope,
  drafts,
  status,
  enabled,
  revision,
  refresh,
  theme,
  onOpenAttachment,
}: LibraryViewState & {
  channel: LibraryChannel;
  theme: LibraryViewProps['theme'];
}) {
  const { reads, writes } = channel;
  const canRead = enabled && status.value.read;
  const canWrite = canRead && status.value.write;
  const { trackDownload, downloadError } = useDownloadFeedback(canRead);
  const { query, setQuery, activeQuery, offset, offsets, setOffsets } = useCatalogNavigation(
    scope,
    drafts,
  );
  const rangeKey = draftKey(scope, 'range', activeQuery, String(offset));
  const { selection, selected } = useCatalogSelection(drafts, rangeKey);
  const libraryId = status.value.id;
  const page = useCatalogPage({
    reads,
    rangeKey,
    readable: canRead,
    offset,
    query: activeQuery,
    revision,
  });
  const entries = query.trim() === activeQuery ? page.value?.sources : undefined;
  useEffect(() => {
    if (entries) selection.reconcile(entries.map((entry) => entry.id));
  }, [entries, selection]);
  const selectedId = entries?.some((entry) => entry.id === selected.primaryId)
    ? (selected.primaryId ?? '')
    : '';
  const detail = useCatalogDetail(reads, canRead, selectedId, revision);
  const [batch, setBatch] = useState<LibraryBatch>();
  const [batchPoll, setBatchPoll] = useState(0);
  const [error, setError] = useState('');
  const manualForm = useRef<HTMLDetailsElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const batchResult = useLibraryRead(
    draftKey(scope, 'batch', String(canRead), batch?.id ?? ''),
    canRead && batch ? () => reads['library.batch']({ batchId: batch.id, limit: 25 }) : undefined,
    revision + batchPoll,
  );
  const currentBatch = batchResult.value?.batch ?? (canRead ? batch : undefined);
  useEffect(() => {
    if (batchResult.error || !currentBatch) return;
    if (currentBatch.state !== 'queued' && currentBatch.state !== 'running') return;
    const timer = setTimeout(() => setBatchPoll((value) => value + 1), 800);
    return () => clearTimeout(timer);
  }, [batchResult.error, currentBatch]);
  const onBatch = (value: LibraryBatch) => {
    setBatch(value);
    refresh();
  };
  return (
    <section className="scholoom-library-ui" data-theme={theme} aria-label="文献库">
      <CatalogLookup
        query={query}
        readable={canRead}
        currentPage={offsets.length}
        hasNext={!!entries && page.value?.nextOffset !== undefined}
        onQueryChange={(value) => {
          setQuery(value);
          setOffsets([0]);
        }}
        onPrevious={() => setOffsets((current) => current.slice(0, -1))}
        onNext={() => {
          const next = page.value?.nextOffset;
          if (next !== undefined) setOffsets((current) => [...current, next]);
        }}
      >
        {writes?.['library.ingest'] ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canWrite}
            onClick={() => {
              if (manualForm.current) manualForm.current.open = true;
              titleRef.current?.focus();
            }}
          >
            新建题录
          </button>
        ) : null}
      </CatalogLookup>
      {[
        ...new Set([
          error,
          status.error,
          page.error,
          detail.error,
          batchResult.error,
          downloadError,
        ]),
      ]
        .filter(Boolean)
        .map((message) => (
          <p key={message} className="business-error" role="alert">
            {message}
          </p>
        ))}
      {writes?.['library.ingest'] ? (
        <fieldset className="project-controls" disabled={!canWrite}>
          <CatalogIngest
            ingest={writes['library.ingest']}
            scope={scope}
            drafts={drafts}
            writable={canWrite}
            manualForm={manualForm}
            titleRef={titleRef}
            onBatch={onBatch}
            onError={setError}
          />
        </fieldset>
      ) : null}
      {currentBatch ? (
        <BatchStatus
          batch={currentBatch}
          result={batchResult.value}
          refresh={() => setBatchPoll((value) => value + 1)}
        />
      ) : null}
      {!canRead ? (
        <p role="status">需先授权库读取。</p>
      ) : entries ? (
        entries.length ? (
          <CatalogItemList
            entries={entries}
            selection={selection}
            scope={scope}
            rangeKey={rangeKey}
            drafts={drafts}
          />
        ) : (
          <p role="status">没有匹配的题录</p>
        )
      ) : page.error ? null : (
        <p role="status">正在读取题录…</p>
      )}
      {detail.value ? (
        <section className="catalog-item-pane" aria-label="题录详情" key={detail.value.id}>
          <MetadataEditor
            detail={detail.value}
            scope={scope}
            drafts={drafts}
            enabled={enabled}
            readable={canRead}
            writable={canWrite}
            update={writes?.['library.update']}
            refresh={refresh}
          />
          <div className="catalog-section">
            <div className="catalog-section-header">附件</div>
            <AttachmentsPanel
              libraryId={libraryId}
              reads={reads}
              importFiles={writes?.['library.importFiles']}
              enabled={enabled}
              readable={canRead}
              writable={canWrite}
              sourceId={detail.value.id}
              tick={revision}
              onBatch={onBatch}
              trackDownload={trackDownload}
              {...(onOpenAttachment ? { onOpenAttachment } : {})}
            />
          </div>
        </section>
      ) : null}
    </section>
  );
}

function BatchStatus({
  batch,
  result,
  refresh,
}: {
  batch: LibraryBatch;
  result: Awaited<ReturnType<LibraryChannel['reads']['library.batch']>> | undefined;
  refresh: () => void;
}) {
  const states = {
    queued: '排队中',
    running: '处理中',
    completed: '已完成',
    interrupted: '已中断',
  };
  return (
    <div className="catalog-section">
      <p role="status" aria-label="当前批次">
        批次 {states[batch.state]}
      </p>
      {result?.entries.some((entry) => entry.error) ? (
        <ul>
          {result.entries.flatMap((entry) =>
            entry.error ? [<li key={entry.index}>{entry.error.message}</li>] : [],
          )}
        </ul>
      ) : null}
      {batch.state === 'queued' || batch.state === 'running' ? (
        <button type="button" className="btn" onClick={refresh}>
          刷新批次
        </button>
      ) : null}
    </div>
  );
}
