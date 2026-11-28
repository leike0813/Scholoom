/**
 * 有界浏览库集合层级；只报告可用选择，不持有编辑器或整理草稿。
 */
import type { KernelClient } from '@scholoom/client';
import { useLibraryRead } from '@scholoom/library-ui/workbench';
import type { LibraryCollection } from '@scholoom/protocol';
import { useRef, useState } from 'react';

const PAGE = 25;

export type CollectionPath = { id: string; name: string };

export interface CollectionBrowserProps {
  client: KernelClient;
  libraryId: string;
  enabled: boolean;
  readable: boolean;
  disabled?: boolean;
  excludedId?: string;
  selectedId?: string | null;
  refresh: number;
  selectionLabel?: string;
  onChoose: (collection: LibraryCollection, path: CollectionPath[]) => void;
}

export function CollectionBrowser({
  client,
  libraryId,
  enabled,
  readable,
  disabled = false,
  excludedId,
  selectedId,
  refresh,
  selectionLabel = '选择目标父集合',
  onChoose,
}: CollectionBrowserProps) {
  const canRead = enabled && readable;
  const [path, setPath] = useState<CollectionPath[]>([]);
  const [offset, setOffset] = useState(0);
  const libraryRevision = useRef<number | undefined>(undefined);
  const lastRefresh = useRef(refresh);
  const lastCanRead = useRef(canRead);
  if (lastRefresh.current !== refresh) {
    lastRefresh.current = refresh;
    libraryRevision.current = undefined;
  }
  if (lastCanRead.current !== canRead) {
    lastCanRead.current = canRead;
    libraryRevision.current = undefined;
  }
  const parentId = path.at(-1)?.id ?? null;
  const read = useLibraryRead(
    [
      'collection-browser',
      libraryId,
      parentId ?? 'root',
      String(offset),
      String(canRead),
      String(refresh),
    ].join(':'),
    canRead
      ? () =>
          client.call('library.collections', {
            libraryId,
            parentId,
            offset,
            limit: PAGE,
            ...(offset > 0 && libraryRevision.current !== undefined
              ? { observedLibraryRevision: libraryRevision.current }
              : {}),
          })
      : undefined,
  );
  if (read.value?.libraryRevision !== undefined)
    libraryRevision.current = read.value.libraryRevision;

  const collections = (read.value?.collections ?? []).filter(
    (collection) => collection.id !== excludedId,
  );
  const choiceName = selectionLabel.replace(/^选择/, '');
  const blocked = disabled || !canRead;

  const browse = (next: CollectionPath[]) => {
    setPath(next);
    setOffset(0);
  };

  return (
    <>
      <p className="empty-hint">当前浏览：{path.at(-1)?.name ?? '根集合'}</p>
      <div className="file-view-controls">
        <button
          type="button"
          className="btn btn-sm"
          aria-current={path.length ? undefined : 'location'}
          disabled={blocked}
          onClick={() => browse([])}
        >
          根集合
        </button>
        {path.map((entry, index) => (
          <button
            key={entry.id}
            type="button"
            className="btn btn-sm"
            aria-current={index === path.length - 1 ? 'location' : undefined}
            disabled={blocked}
            onClick={() => browse(path.slice(0, index + 1))}
          >
            {entry.name}
          </button>
        ))}
      </div>
      {path.length ? (
        <div className="file-view-controls">
          <button
            type="button"
            className="btn"
            disabled={blocked}
            onClick={() => browse(path.slice(0, -1))}
          >
            返回上一级
          </button>
        </div>
      ) : null}
      {!canRead ? (
        <p className="empty-hint">需先授权库读取才能浏览目标父级。</p>
      ) : read.error ? (
        <p className="business-error" role="alert">
          {read.error}
        </p>
      ) : !read.value ? (
        <p role="status">正在读取当前层集合…</p>
      ) : !collections.length ? (
        <p className="empty-hint">当前层没有其他可选的集合。</p>
      ) : (
        <ul className="collection-navigation-list" aria-label={`可选${choiceName}`}>
          {collections.map((collection) => {
            const targetPath = [...path, { id: collection.id, name: collection.name }];
            return (
              <li key={collection.id} className="collection-navigation-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label={`${selectionLabel} ${collection.name}`}
                  aria-pressed={selectedId === collection.id}
                  disabled={disabled}
                  onClick={() => onChoose(collection, targetPath)}
                >
                  {collection.name}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label={`浏览集合 ${collection.name} 的子集合`}
                  disabled={disabled}
                  onClick={() => browse(targetPath)}
                >
                  子集合
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {read.value ? (
        <div className="file-view-controls">
          {offset > 0 ? (
            <button
              type="button"
              className="btn btn-sm"
              aria-label="上一页父级候选"
              disabled={disabled}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              上一页
            </button>
          ) : null}
          {read.value.nextOffset !== undefined ? (
            <button
              type="button"
              className="btn btn-sm"
              aria-label="下一页父级候选"
              disabled={disabled}
              onClick={() => setOffset(read.value?.nextOffset ?? offset)}
            >
              下一页
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
