import type { KernelClient } from '@scholoom/client';
import { useLibraryRead } from '@scholoom/library-ui/workbench';
import type { LibraryCollection } from '@scholoom/protocol';
import { useEffect, useRef, useState } from 'react';
import { draftKey, readDraft, writeDraft } from '../drafts';
import { IconEdit } from '../shell/icons';
import { CollectionDetailsEditor } from './CollectionDetailsEditor';

interface NavigationProps {
  client: KernelClient;
  scope: string;
  enabled: boolean;
  libraryId: string;
  readable: boolean;
  writable: boolean;
  revision: number;
  selectedId: string;
  currentView: 'all' | 'collection' | 'unfiled' | 'other';
  onSelect: (id: string) => void;
  onUnfiled: () => void;
}

interface TreeProps extends NavigationProps {
  tick: number;
  onEdit: (collection: LibraryCollection) => void;
}

type EditingCollection = { id: string; name: string };

const readEditing = (key: string): EditingCollection | undefined => {
  try {
    const value: unknown = JSON.parse(readDraft(key) || 'null');
    if (
      value &&
      typeof value === 'object' &&
      'id' in value &&
      'name' in value &&
      typeof value.id === 'string' &&
      typeof value.name === 'string' &&
      value.id &&
      value.name
    )
      return { id: value.id, name: value.name };
  } catch {
    /* 损坏的入口选择不覆盖集合草稿；用户可重新从导航行打开。 */
  }
  return undefined;
};

function CollectionBranch({ collection, ...props }: TreeProps & { collection: LibraryCollection }) {
  const key = draftKey(props.scope, 'expanded', collection.id);
  const [expanded, setExpanded] = useState(() => readDraft(key) === 'true');
  return (
    <li>
      <div className="collection-navigation-row">
        <button
          type="button"
          className="collection-nav-toggle"
          aria-expanded={expanded}
          aria-label={`${expanded ? '收起' : '展开'}集合 ${collection.name}`}
          onClick={() => {
            setExpanded(!expanded);
            writeDraft(key, String(!expanded));
          }}
        >
          {expanded ? '▾' : '▸'}
        </button>
        <button
          type="button"
          className="collection-nav-item"
          aria-current={
            props.currentView === 'collection' && props.selectedId === collection.id
              ? 'page'
              : undefined
          }
          onClick={() => props.onSelect(collection.id)}
        >
          <span className="collection-nav-item__label">{collection.name}</span>
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--sm collection-nav-edit"
          aria-label={`编辑集合 ${collection.name}`}
          disabled={!props.enabled || !props.readable || !props.writable || !props.libraryId}
          title={!props.writable ? '需先授权库写入' : `编辑集合 ${collection.name}`}
          onClick={() => props.onEdit(collection)}
        >
          <IconEdit />
        </button>
      </div>
      {expanded && <CollectionLevel {...props} parentId={collection.id} />}
    </li>
  );
}

function CollectionLevel(props: TreeProps & { parentId: string | null }) {
  const pageKey = draftKey(props.scope, 'collections', props.parentId ?? 'root');
  const canRead = props.enabled && props.readable;
  const libraryRevision = useRef<number | undefined>(undefined);
  const lastTick = useRef(props.tick);
  const [offset, setOffset] = useState(() => {
    const value = Number(readDraft(pageKey));
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  });
  if (lastTick.current !== props.tick) {
    lastTick.current = props.tick;
    libraryRevision.current = undefined;
  }
  const result = useLibraryRead(
    `${pageKey}:${props.libraryId}:${offset}:${canRead}`,
    canRead
      ? () =>
          props.client.call('library.collections', {
            libraryId: props.libraryId,
            parentId: props.parentId,
            offset,
            limit: 25,
            ...(offset > 0 && libraryRevision.current !== undefined
              ? { observedLibraryRevision: libraryRevision.current }
              : {}),
          })
      : undefined,
    props.tick,
  );
  if (result.value?.libraryRevision !== undefined)
    libraryRevision.current = result.value.libraryRevision;
  const page = (next: number) => {
    setOffset(next);
    writeDraft(pageKey, String(next));
  };
  return (
    <div>
      {result.error && (
        <p className="business-error" role="alert">
          {result.error}
        </p>
      )}
      <ul className="collection-navigation-list">
        {(canRead ? (result.value?.collections ?? []) : []).map((collection) => (
          <CollectionBranch key={collection.id} {...props} collection={collection} />
        ))}
      </ul>
      {canRead && result.value && !result.value.collections.length && (
        <p className="empty-hint">没有子集合</p>
      )}
      {offset > 0 || result.value?.nextOffset !== undefined ? (
        <div className="file-view-controls">
          {offset > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              aria-label="上一页导航集合"
              disabled={!canRead}
              onClick={() => page(Math.max(0, offset - 25))}
            >
              上一页
            </button>
          )}
          {result.value?.nextOffset !== undefined && (
            <button
              type="button"
              className="btn btn-sm"
              aria-label="下一页导航集合"
              disabled={!canRead}
              onClick={() => page(result.value?.nextOffset ?? offset)}
            >
              下一页
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function CollectionNavigation(props: NavigationProps) {
  const key = draftKey(props.scope, 'navigation-collapsed');
  const editingKey = draftKey(props.scope, 'collection-editing', props.libraryId);
  const [collapsed, setCollapsed] = useState(() => readDraft(key) === 'true');
  const [editing, setEditing] = useState<EditingCollection | undefined>(() =>
    readEditing(editingKey),
  );
  const [navigationTick, setNavigationTick] = useState(0);
  const editingRef = useRef(editing);
  const editingKeyRef = useRef(editingKey);
  editingRef.current = editing;
  editingKeyRef.current = editingKey;

  useEffect(() => {
    const next = readEditing(editingKey);
    editingRef.current = next;
    setEditing(next);
  }, [editingKey]);

  const openEditing = (collection: LibraryCollection) => {
    const next = { id: collection.id, name: collection.name };
    editingRef.current = next;
    setEditing(next);
    writeDraft(editingKey, JSON.stringify(next));
  };
  const closeEditing = () => {
    editingRef.current = undefined;
    setEditing(undefined);
    writeDraft(editingKey, '');
  };
  const rememberName = (id: string, name: string) => {
    if (editingRef.current?.id !== id || editingKeyRef.current !== editingKey) return;
    const next = { id, name };
    editingRef.current = next;
    setEditing(next);
    writeDraft(editingKey, JSON.stringify(next));
  };
  return (
    <nav aria-label="文献集合导航" className="collection-navigation">
      <button
        type="button"
        className="collection-nav-heading"
        aria-expanded={!collapsed}
        onClick={() => {
          setCollapsed(!collapsed);
          writeDraft(key, String(!collapsed));
        }}
      >
        <span>集合导航</span>
        <span aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
      </button>
      {!collapsed && (
        <div className="collection-nav-body">
          {editing ? (
            <CollectionDetailsEditor
              key={`${props.libraryId}:${editing.id}`}
              client={props.client}
              libraryId={props.libraryId}
              collectionId={editing.id}
              collectionName={editing.name}
              enabled={props.enabled}
              readable={props.readable}
              writable={props.writable}
              onChanged={(changedId, name) => {
                setNavigationTick((value) => value + 1);
                if (name) rememberName(changedId, name);
              }}
              onClose={closeEditing}
            />
          ) : null}
          <button
            type="button"
            className="collection-nav-item"
            aria-current={props.currentView === 'all' ? 'page' : undefined}
            onClick={() => props.onSelect('')}
          >
            <span className="collection-nav-item__label">全部题录</span>
          </button>
          <button
            type="button"
            className="collection-nav-item"
            aria-current={props.currentView === 'unfiled' ? 'page' : undefined}
            disabled={!props.enabled || !props.readable}
            onClick={props.onUnfiled}
          >
            <span className="collection-nav-item__label">未分类题录</span>
          </button>
          <CollectionLevel
            {...props}
            tick={props.revision + navigationTick}
            onEdit={openEditing}
            parentId={null}
          />
        </div>
      )}
    </nav>
  );
}
