import type { CslMetadata, LibrarySource } from '@scholoom/protocol/library';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { CatalogItemForm } from './CatalogItemForm.js';
import { draftKey, type LibraryDrafts } from './drafts.js';
import type { LibraryWrites } from './ports.js';

const saving = new Set<string>();
const saveListeners = new Set<() => void>();
const librarySaves = {
  has: (key: string) => saving.has(key),
  subscribe: (listener: () => void) => {
    saveListeners.add(listener);
    return () => {
      saveListeners.delete(listener);
    };
  },
  set(key: string, active: boolean) {
    if (active) saving.add(key);
    else saving.delete(key);
    for (const listener of saveListeners) listener();
  },
};

interface MetadataEditorProps {
  detail: LibrarySource;
  scope: string;
  drafts: LibraryDrafts;
  enabled: boolean;
  readable: boolean;
  update?: LibraryWrites['library.update'] | undefined;
  writable: boolean;
  refresh: () => void;
  legacyDraft?: (() => string) | undefined;
  exportCsl?: boolean;
  organization?: (fields: {
    collectionIds: readonly string[];
    relatedIds: readonly string[];
    changeCollections: (ids: readonly string[]) => void;
    changeRelated: (ids: readonly string[]) => void;
  }) => ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export function MetadataEditor({
  detail,
  scope,
  drafts,
  enabled,
  readable,
  update,
  writable,
  refresh,
  legacyDraft,
  exportCsl,
  organization,
  actions,
  children,
}: MetadataEditorProps) {
  const selectedId = detail.id;
  const [editId, setEditId] = useState('');
  const [editRevision, setEditRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const savingKey = draftKey(scope, 'saving', selectedId);
  const saving = useSyncExternalStore(librarySaves.subscribe, () => librarySaves.has(savingKey));
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [objectError, setObjectError] = useState('');
  const [confirmReload, setConfirmReload] = useState(false);
  const [metadataText, setMetadataText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [originalTags, setOriginalTags] = useState<readonly string[]>();
  const [chosenCollections, setChosenCollections] = useState<readonly string[]>([]);
  const [chosenRelated, setChosenRelated] = useState<readonly string[]>([]);
  const metadataDraft = useCallback(
    (sourceId: string) => draftKey(scope, 'metadata', sourceId),
    [scope],
  );
  const editSnapshot = JSON.stringify({
    id: editId,
    revision: editRevision,
    metadataText,
    tagsText,
    originalTags,
    chosenCollections,
    chosenRelated,
  });
  const currentEdit = useRef({ id: editId, snapshot: editSnapshot });
  currentEdit.current = { id: editId, snapshot: editSnapshot };
  useEffect(
    () =>
      drafts.subscribe(metadataDraft(selectedId), () => {
        if (currentEdit.current.id !== selectedId) return;
        const stored = drafts.read(metadataDraft(selectedId));
        if (!stored) {
          setDirty(false);
          return;
        }
        try {
          const draft = JSON.parse(stored);
          if (Number.isInteger(draft.revision))
            setEditRevision((current) => Math.max(current, draft.revision));
        } catch {
          /* An invalid draft remains available for recovery. */
        }
      }),
    [drafts, metadataDraft, selectedId],
  );
  useEffect(() => {
    const key = draftKey(scope, 'error', selectedId);
    setObjectError(drafts.read(key));
    setConfirmReload(false);
    return drafts.subscribe(key, () => setObjectError(drafts.read(key)));
  }, [drafts, scope, selectedId]);
  // 草稿只在切换条目或显式重读时替换，库范围刷新不覆盖未保存的更正。
  useEffect(() => {
    if (detail.id === editId && (dirty || detail.revision <= editRevision)) return;
    let saved:
      | {
          revision: number;
          metadataText: string;
          tagsText: string;
          originalTags?: readonly string[] | null;
          chosenCollections: string[];
          chosenRelated: string[];
        }
      | undefined;
    try {
      const value = JSON.parse(drafts.read(metadataDraft(detail.id)) || 'null');
      if (
        value &&
        Number.isInteger(value.revision) &&
        typeof value.metadataText === 'string' &&
        typeof value.tagsText === 'string' &&
        [value.chosenCollections, value.chosenRelated].every(
          (ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'),
        )
      )
        saved = value;
    } catch {
      /* Keep the authoritative record readable if local storage was edited. */
    }
    setEditId(detail.id);
    setEditRevision(saved?.revision ?? detail.revision);
    setDirty(!!saved);
    setMetadataText(saved?.metadataText ?? JSON.stringify(detail.metadata, null, 2));
    setTagsText(saved?.tagsText ?? detail.tags.join(', '));
    setOriginalTags(
      saved?.originalTags === null
        ? undefined
        : Array.isArray(saved?.originalTags) &&
            saved.originalTags.every((tag) => typeof tag === 'string')
          ? saved.originalTags
          : !saved || saved.tagsText === detail.tags.join(', ')
            ? detail.tags
            : undefined,
    );
    setChosenCollections(saved?.chosenCollections ?? [...detail.collectionIds]);
    setChosenRelated(saved?.chosenRelated ?? [...detail.relatedIds]);
  }, [detail, dirty, editId, editRevision, metadataDraft, drafts]);

  useEffect(() => {
    if (dirty && editId === selectedId)
      drafts.write(
        metadataDraft(editId),
        JSON.stringify({
          revision: editRevision,
          metadataText,
          tagsText,
          originalTags: originalTags ?? null,
          chosenCollections,
          chosenRelated,
        }),
      );
  }, [
    dirty,
    editId,
    selectedId,
    editRevision,
    metadataText,
    tagsText,
    originalTags,
    chosenCollections,
    chosenRelated,
    metadataDraft,
    drafts,
  ]);

  const saveDetail = async () => {
    if (!update || !writable || !readable || saving || confirmReload || editId !== detail.id)
      return;
    if (librarySaves.has(savingKey)) return;
    librarySaves.set(savingKey, true);
    const errorKey = draftKey(scope, 'error', detail.id);
    drafts.write(errorKey, '');
    setObjectError('');
    try {
      const submitted = currentEdit.current;
      let metadata: CslMetadata;
      try {
        metadata = JSON.parse(metadataText) as CslMetadata;
      } catch {
        throw new Error('题录草稿格式无效，草稿已保留；请重新读取题录后继续。');
      }
      const updated = await update({
        sourceId: detail.id,
        revision: editRevision,
        metadata,
        tags: originalTags
          ? [...originalTags]
          : [
              ...new Set(
                tagsText
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean),
              ),
            ],
        collectionIds: [...chosenCollections],
        relatedIds: [...chosenRelated],
      });
      if (updated.id !== detail.id || updated.revision <= editRevision)
        throw new Error('题录回执与原更正不符，请重新读取。');
      const key = metadataDraft(detail.id);
      try {
        const draft = JSON.parse(drafts.read(key) || 'null');
        if (draft?.revision === editRevision) {
          const same =
            draft.metadataText === metadataText &&
            draft.tagsText === tagsText &&
            JSON.stringify(draft.originalTags) === JSON.stringify(originalTags ?? null) &&
            JSON.stringify(draft.chosenCollections) === JSON.stringify(chosenCollections) &&
            JSON.stringify(draft.chosenRelated) === JSON.stringify(chosenRelated);
          drafts.write(key, same ? '' : JSON.stringify({ ...draft, revision: updated.revision }));
        }
      } catch {
        /* Preserve an unreadable local draft for explicit recovery. */
      }
      if (mounted.current && currentEdit.current.id === detail.id) {
        setEditRevision((current) => (current === editRevision ? updated.revision : current));
        if (currentEdit.current.snapshot === submitted.snapshot) {
          setDirty(false);
        }
      }
      if (mounted.current) refresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '保存未完成，请核对当前状态。';
      drafts.write(errorKey, message);
      if (mounted.current) setObjectError(message);
    } finally {
      librarySaves.set(savingKey, false);
    }
  };

  const reloadDetail = () => {
    if (librarySaves.has(savingKey)) return;
    drafts.write(metadataDraft(detail.id), '');
    setEditRevision(0);
    setDirty(false);
    setConfirmReload(false);
    drafts.write(draftKey(scope, 'error', detail.id), '');
    setObjectError('');
    refresh();
  };

  return (
    <div className="catalog-section" id={organization ? 'section-metadata' : undefined}>
      <p>
        版本 {detail.version} · 更新于 {detail.updatedAt}
      </p>
      <fieldset className="project-controls" disabled={!enabled}>
        {objectError ? (
          <p className="business-error" role="alert">
            {objectError}
          </p>
        ) : null}
        {!dirty && legacyDraft?.() ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (drafts.read(metadataDraft(detail.id))) return;
              drafts.write(metadataDraft(detail.id), legacyDraft());
              setEditRevision(0);
              refresh();
            }}
          >
            恢复旧题录草稿
          </button>
        ) : null}
        <CatalogItemForm
          value={editId === detail.id ? metadataText : JSON.stringify(detail.metadata)}
          disabled={!writable || !update}
          onChange={(value) => {
            setMetadataText(value);
            setDirty(true);
          }}
        />
        {exportCsl ? (
          <details>
            <summary>CSL JSON 导出（交换格式）</summary>
            <label>
              CSL JSON 导出
              <textarea
                className="composer-input"
                aria-label="题录 CSL JSON"
                rows={10}
                spellCheck={false}
                readOnly
                value={metadataText}
              />
            </label>
          </details>
        ) : null}
        <label id={organization ? 'section-tags' : undefined}>
          标签
          <input
            aria-label="题录标签"
            value={tagsText}
            readOnly={!writable || !update}
            onChange={(event) => {
              setTagsText(event.target.value);
              setOriginalTags(undefined);
              setDirty(true);
            }}
          />
        </label>
        {organization?.({
          collectionIds: editId === detail.id ? chosenCollections : detail.collectionIds,
          relatedIds: editId === detail.id ? chosenRelated : detail.relatedIds,
          changeCollections: (ids) => {
            setChosenCollections(ids);
            setDirty(true);
          },
          changeRelated: (ids) => {
            setChosenRelated(ids);
            setDirty(true);
          },
        })}
        <div className="file-view-controls">
          {update ? (
            <button
              type="button"
              className="btn"
              disabled={!writable || !readable || saving || confirmReload || editId !== detail.id}
              onClick={() => void saveDetail()}
            >
              保存题录更正
            </button>
          ) : null}
          <button
            type="button"
            className="btn"
            disabled={!readable || saving}
            onClick={() => (dirty ? setConfirmReload(true) : reloadDetail())}
          >
            重新读取题录
          </button>
          {actions}
        </div>
        {confirmReload ? (
          <div role="alertdialog" aria-label="确认丢弃题录草稿">
            <p>重新读取会丢弃当前更正。</p>
            <button type="button" className="btn" disabled={saving} onClick={reloadDetail}>
              丢弃并重新读取
            </button>
            <button type="button" className="btn" onClick={() => setConfirmReload(false)}>
              保留草稿
            </button>
          </div>
        ) : null}
        {children}
      </fieldset>
    </div>
  );
}
