import type { KernelClient } from '@scholoom/client';
import { useLibraryRead } from '@scholoom/library-ui/workbench';
import type { TrashRecord, TrashTarget } from '@scholoom/protocol';
import { useState } from 'react';
import { IconChevronLeft, IconChevronRight } from '../shell/icons';
import { PurgePendingAction, TrashRecordAction } from './TrashActions';

const PAGE = 25;
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const stateLabel: Record<TrashRecord['state'], string> = {
  active: '可用',
  trashed: '已回收',
  purging: '正在永久删除',
  purged: '已永久删除',
};
const actorLabel: Record<TrashRecord['actor']['kind'], string> = {
  human: '人',
  agent: 'Agent',
  system: '系统',
};
const actionLabel: Record<TrashRecord['state'], string> = {
  active: '恢复',
  trashed: '移到回收站',
  purging: '开始永久删除',
  purged: '永久删除',
};

const shownTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : dateFormat.format(date);
};

export function TrashSection({
  client,
  libraryId,
  readable,
  writable,
  tick,
}: {
  client: KernelClient;
  libraryId: string;
  readable: boolean;
  writable: boolean;
  tick: number;
}) {
  const [open, setOpen] = useState(false);
  const [offsets, setOffsets] = useState([0]);
  const [refreshed, setRefreshed] = useState(0);
  const offset = offsets.at(-1) ?? 0;
  const read = useLibraryRead(
    `trash:${libraryId}:${readable}:${open}:${offset}`,
    open && readable
      ? () => client.call('library.trash', { libraryId, offset, limit: PAGE })
      : undefined,
    tick + refreshed,
  );
  const page = open && readable ? read.value : undefined;
  const records = page?.records ?? [];
  const changed = () => setRefreshed((value) => value + 1);

  return (
    <details
      className="library-utility-drawer"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>回收站</summary>
      <div className="library-drawer-panel">
        {!readable ? (
          <p className="empty-hint">需先授权库读取。</p>
        ) : read.error ? (
          <p className="business-error" role="alert">
            {read.error}
          </p>
        ) : open && !read.value ? (
          <p className="empty-hint">正在读取回收站…</p>
        ) : open && !records.length ? (
          <p className="empty-hint">回收站里没有内容。</p>
        ) : open ? (
          <>
            <ul className="library-trash-list">
              {records.map((record) => (
                <li key={`${record.target.kind}:${record.target.id}`}>
                  <div className="catalog-section-header">
                    <span>{record.title}</span>
                    {record.target.kind === 'analysis' ? (
                      <span className="badge">分析成果</span>
                    ) : null}
                    {record.target.kind === 'collection' ? (
                      <span className="badge">集合</span>
                    ) : null}
                    <span className="badge">{stateLabel[record.state]}</span>
                  </div>
                  <p className="settings-card__meta">{shownTime(record.occurredAt)}</p>
                  {record.state === 'trashed' ? (
                    <div className="ui-actions">
                      <TrashRecordAction
                        client={client}
                        libraryId={libraryId}
                        target={record.target}
                        revision={record.revision}
                        title={record.title}
                        writable={writable}
                        onChanged={changed}
                        action="restore"
                      />
                      <TrashRecordAction
                        client={client}
                        libraryId={libraryId}
                        target={record.target}
                        revision={record.revision}
                        title={record.title}
                        writable={writable}
                        onChanged={changed}
                        action="purge"
                      />
                    </div>
                  ) : null}
                  {record.state === 'purging' ? (
                    <PurgePendingAction
                      key={`${record.target.kind}:${record.target.id}:${record.requestId}:${record.revision}`}
                      client={client}
                      libraryId={libraryId}
                      target={record.target}
                      revision={record.revision}
                      title={record.title}
                      requestId={record.requestId}
                      writable={writable}
                      onChanged={changed}
                    />
                  ) : null}
                  <TrashHistory
                    client={client}
                    libraryId={libraryId}
                    target={record.target}
                    readable={readable}
                    tick={tick + refreshed}
                  />
                </li>
              ))}
            </ul>
            <div className="file-view-controls">
              <button
                type="button"
                className="icon-btn icon-btn--sm icon-btn--bordered"
                title="上一页回收站"
                aria-label="上一页回收站"
                disabled={offsets.length < 2}
                onClick={() => setOffsets((current) => current.slice(0, -1))}
              >
                <IconChevronLeft />
              </button>
              <button
                type="button"
                className="icon-btn icon-btn--sm icon-btn--bordered"
                title="下一页回收站"
                aria-label="下一页回收站"
                disabled={page?.nextOffset === undefined}
                onClick={() => {
                  const next = page?.nextOffset;
                  if (next !== undefined) setOffsets((current) => [...current, next]);
                }}
              >
                <IconChevronRight />
              </button>
            </div>
          </>
        ) : null}
      </div>
    </details>
  );
}

function TrashHistory({
  client,
  libraryId,
  target,
  readable,
  tick,
}: {
  client: KernelClient;
  libraryId: string;
  target: TrashTarget;
  readable: boolean;
  tick: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>操作历史</summary>
      {open ? (
        <TrashHistoryList
          client={client}
          libraryId={libraryId}
          target={target}
          readable={readable}
          tick={tick}
        />
      ) : null}
    </details>
  );
}

function TrashHistoryList({
  client,
  libraryId,
  target,
  readable,
  tick,
}: {
  client: KernelClient;
  libraryId: string;
  target: TrashTarget;
  readable: boolean;
  tick: number;
}) {
  const [offsets, setOffsets] = useState([0]);
  const offset = offsets.at(-1) ?? 0;
  const read = useLibraryRead(
    `trash-history:${libraryId}:${target.kind}:${target.id}:${readable}:${offset}`,
    readable
      ? () =>
          client.call('library.trashHistory', {
            libraryId,
            target,
            offset,
            limit: PAGE,
          })
      : undefined,
    tick,
  );
  const records = read.value?.records ?? [];

  if (!readable) return <p className="empty-hint">需先授权库读取。</p>;
  if (read.error)
    return (
      <p className="business-error" role="alert">
        {read.error}
      </p>
    );
  if (!read.value) return <p className="empty-hint">正在读取操作历史…</p>;
  if (!records.length) return <p className="empty-hint">暂无操作历史。</p>;

  return (
    <>
      <ul>
        {records.map((record) => (
          <li key={record.requestId}>
            {actorLabel[record.actor.kind]} · {shownTime(record.occurredAt)} ·{' '}
            {actionLabel[record.state]}
          </li>
        ))}
      </ul>
      <div className="file-view-controls">
        <button
          type="button"
          className="icon-btn icon-btn--sm icon-btn--bordered"
          title="上一页历史"
          aria-label="上一页历史"
          disabled={offsets.length < 2}
          onClick={() => setOffsets((current) => current.slice(0, -1))}
        >
          <IconChevronLeft />
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--sm icon-btn--bordered"
          title="下一页历史"
          aria-label="下一页历史"
          disabled={read.value.nextOffset === undefined}
          onClick={() => {
            const next = read.value?.nextOffset;
            if (next !== undefined) setOffsets((current) => [...current, next]);
          }}
        >
          <IconChevronRight />
        </button>
      </div>
    </>
  );
}
