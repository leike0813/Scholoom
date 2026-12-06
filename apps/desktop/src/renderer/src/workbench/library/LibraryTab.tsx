import type { KernelClient } from '@scholoom/client';
import { type LibraryChannel, type LibraryDrafts, LibraryView } from '@scholoom/library-ui';
import {
  CatalogIngest,
  CatalogItemList,
  MetadataEditor,
  CATALOG_PAGE_SIZE as PAGE,
  useCatalogDetail,
  useCatalogNavigation,
  useCatalogPage,
  useCatalogSelection,
  useDownloadFeedback,
  useLibraryRead as useRead,
} from '@scholoom/library-ui/workbench';
import type {
  CatalogQuery,
  CatalogSelection as CatalogSelectionSnapshot,
  LibraryAttachment,
  LibraryBatch,
  LibraryNote,
  LibrarySearchInputs,
  LibraryStatus,
  ResourceRef,
  SavedSearch,
  SearchReceipt,
} from '@scholoom/protocol';
import { checkCatalogQuery, validateLibrarySearch } from '@scholoom/protocol/library';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AttachmentImport, AttachmentsPanel } from '../AttachmentsPanel';
import { useContextContribution } from '../context-contributions';
import { workbenchInstanceId } from '../context-drafts';
import { draftKey, readDraft, subscribeDraft, writeDraft } from '../drafts';
import { ConfirmAction } from '../shell/menu';
import { CatalogItemPane } from './CatalogItemPane';
import { CatalogOriginalActions } from './CatalogOriginalActions';
import { CatalogSearchEditor } from './CatalogSearchEditor';
import { CollectionNavigation } from './CollectionNavigation';
import { FulltextSearch } from './FulltextSearch';
import { LibraryCitationActions } from './LibraryCitationActions';
import { LibraryOrganizationActions } from './LibraryOrganizationActions';
import { LibraryToolbar } from './LibraryToolbar';
import { type LibraryDetailsContribution, PublishLibraryDetails } from './library-details';
import { readCatalogQuery } from './library-state';
import { ReadingSection } from './ReadingSection';
import { RelatedItemsSection } from './RelatedItemsSection';
import { SavedSearchNavigation } from './SavedSearchNavigation';
import { TrashSection } from './TrashSection';

const workbenchDrafts: LibraryDrafts = {
  read: readDraft,
  write: writeDraft,
  subscribe: subscribeDraft,
};
const UNFILED_QUERY: CatalogQuery = {
  version: 1,
  where: { field: 'collectionId', operator: 'exists', value: false },
};
const BATCH_STATE: Record<LibraryBatch['state'], string> = {
  queued: '排队中',
  running: '处理中',
  completed: '已完成',
  interrupted: '已中断',
};
const ENTRY_STATE: Record<string, string> = {
  pending: '未执行',
  created: '已创建',
  reused: '已复用',
  failed: '失败',
};
const EXCLUSION_REASON: Record<string, string> = { externalDependency: '外链未复制' };
/** 文件批次候选用文件名对应输入，题录批次用题名；不展开候选正文。 */
const candidateLabel = (
  kind: LibraryBatch['kind'],
  candidate: Record<string, unknown> | undefined,
) => {
  const value = kind === 'files' ? candidate?.filename : candidate?.title;
  return typeof value === 'string' ? ` · ${value}` : '';
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';

interface LibraryTabProps {
  client: KernelClient;
  enabled: boolean;
  details: LibraryDetailsContribution;
  onOpenResource?: ((material: LibraryAttachment) => void) | undefined;
  onOpenNote?: ((note: LibraryNote, libraryId: string) => void) | undefined;
  onOpenAnalysis?:
    | ((
        ref: Extract<ResourceRef, { source: 'analysis' }>,
        stillCurrent: () => boolean,
      ) => Promise<void>)
    | undefined;
}

export function LibraryTab(props: LibraryTabProps) {
  const { client, enabled } = props;
  const directory = client.getSnapshot().status?.dataDirectory ?? '';
  const channel = useMemo<LibraryChannel>(
    () => ({
      reads: {
        'library.status': (input) => client.call('library.status', input),
        'library.list': (input) => client.call('library.list', input),
        'library.get': (input) => client.call('library.get', input),
        'library.batch': (input) => client.call('library.batch', input),
        'library.attachments': (input) => client.call('library.attachments', input),
        'library.readAttachment': (input) => client.call('library.readAttachment', input),
      },
      writes: {
        'library.ingest': (input) => client.call('library.ingest', input),
        'library.update': (input) => client.call('library.update', input),
        'library.importFiles': (input) => client.call('library.importFiles', input),
      },
      subscribe: (refresh) =>
        client.subscribeChanges((change) => {
          if (change.libraryChanged === true) refresh();
        }),
    }),
    [client],
  );

  return (
    <LibraryView
      channel={channel}
      enabled={enabled}
      drafts={workbenchDrafts}
      instanceScope={draftKey(directory, workbenchInstanceId(), 'library')}
      render={(state) => (
        <LibraryContents key={state.scope} {...props} {...state} channel={channel} />
      )}
    />
  );
}

function LibraryContents({
  client,
  enabled,
  details,
  onOpenResource,
  onOpenNote,
  onOpenAnalysis,
  scope,
  channel,
  drafts,
  status,
  revision,
  refresh,
}: LibraryTabProps & {
  scope: string;
  channel: LibraryChannel;
  drafts: LibraryDrafts;
  status: { value: LibraryStatus; error: string };
  revision: number;
  refresh: () => void;
}) {
  const { contributeSelection } = useContextContribution();
  const directory = client.getSnapshot().status?.dataDirectory ?? '';
  const [error, setError] = useState('');
  const [fulltextMode, setFulltextMode] = useState(
    () => readDraft(draftKey(scope, 'search-mode')) === 'fulltext',
  );

  const [grants, setGrants] = useState({ read: true, write: false, send: false, autoBackup: true });
  const grantsEdited = useRef(false);
  const editGrant = (name: keyof typeof grants, value: boolean) => {
    grantsEdited.current = true;
    setGrants((current) => ({ ...current, [name]: value }));
  };
  const [destination, setDestination] = useState('');
  const [restored, setRestored] = useState('');

  const {
    query,
    setQuery,
    activeQuery,
    setActiveQuery,
    collectionFilter,
    setCollectionFilter,
    tagFilter,
    setTagFilter,
    offsets,
    setOffsets,
    offset,
  } = useCatalogNavigation(scope, drafts);
  const [collectionOffsets, setCollectionOffsets] = useState<number[]>([0]);
  const collectionOffset = collectionOffsets.at(-1) ?? 0;
  const [locatedId, setLocatedId] = useState('');
  const [listRound, setListRound] = useState(0);
  const locateToken = useRef(0);
  const [applied, setApplied] = useState<CatalogQuery | undefined>(() =>
    readCatalogQuery(draftKey(scope, 'applied-search')),
  );
  const [searchDraft, setSearchDraft] = useState<CatalogQuery>(
    () => readCatalogQuery(draftKey(scope, 'search-draft')) ?? applied ?? { version: 1 },
  );
  const [advancedOpen, setAdvancedOpen] = useState(!!applied);
  const [searchError, setSearchError] = useState('');
  const [searchNotice, setSearchNotice] = useState('');
  const [savedOffset, setSavedOffset] = useState(0);
  const [saved, setSaved] = useState<SavedSearch>();
  const [searchName, setSearchName] = useState(() => readDraft(draftKey(scope, 'search-name')));
  const searchEdit = useRef(0);
  const searchCurrent = useRef({ name: searchName, definition: searchDraft });
  searchCurrent.current = { name: searchName, definition: searchDraft };
  const savedOpen = useRef(0);
  type PendingSearch =
    | { kind: 'save'; input: LibrarySearchInputs['library.saveSearch'] }
    | { kind: 'delete'; input: LibrarySearchInputs['library.deleteSavedSearch'] };
  const pendingKey = draftKey(scope, 'search-pending');
  const [pendingSearch, setPendingSearch] = useState<PendingSearch>();
  const [searchBusy, setSearchBusy] = useState(false);
  const [confirmDeleteSearch, setConfirmDeleteSearch] = useState(false);
  const [confirmUnfiled, setConfirmUnfiled] = useState(false);
  const queryRevision = useRef<number | undefined>(undefined);
  useEffect(() => {
    try {
      const raw = readDraft(pendingKey);
      if (raw) {
        const value = JSON.parse(raw) as PendingSearch;
        if (
          (value.kind === 'save' || value.kind === 'delete') &&
          validateLibrarySearch(
            value.kind === 'save' ? 'library.saveSearch' : 'library.deleteSavedSearch',
            'params',
            value.input,
          ) &&
          value.input.libraryId === status.value.id
        )
          setPendingSearch(value);
      }
    } catch {
      /* Preserve damaged local request for diagnosis. */
    }
  }, [pendingKey, status.value.id]);
  useEffect(() => {
    writeDraft(draftKey(scope, 'applied-search'), applied ? JSON.stringify(applied) : '');
  }, [scope, applied]);
  useEffect(() => {
    writeDraft(draftKey(scope, 'search-draft'), JSON.stringify(searchDraft));
  }, [scope, searchDraft]);
  useEffect(() => {
    writeDraft(draftKey(scope, 'search-name'), searchName);
  }, [scope, searchName]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Library changes invalidate applied-query pagination.
  useEffect(() => {
    if (applied && !locatedId) setOffsets([0]);
  }, [revision, applied]);

  const rangeKey = locatedId
    ? draftKey(scope, 'related-location', locatedId)
    : draftKey(
        scope,
        'range',
        activeQuery,
        collectionFilter,
        tagFilter,
        String(offset),
        applied ? JSON.stringify(applied) : '',
      );
  const { selection, selected } = useCatalogSelection(drafts, rangeKey);
  const selectedId = selected.primaryId ?? '';
  const manualForm = useRef<HTMLDetailsElement>(null);
  const managementId = useId();
  const management = useRef<HTMLDivElement>(null);
  const [managementOpen, setManagementOpen] = useState(false);
  const [independentAttachmentsOpen, setIndependentAttachmentsOpen] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyOffsets, setHistoryOffsets] = useState<number[]>([0]);
  const historyOffset = historyOffsets.at(-1) ?? 0;

  const [collectionName, setCollectionName] = useState('');
  const [parentId, setParentId] = useState('');

  const [batchId, setBatchId] = useState('');
  const [batchOffsets, setBatchOffsets] = useState<number[]>([0]);
  const batchOffset = batchOffsets.at(-1) ?? 0;
  const [entryOffsets, setEntryOffsets] = useState<number[]>([0]);
  const entryOffset = entryOffsets.at(-1) ?? 0;
  const [poll, setPoll] = useState(0);

  const currentSelection = useRef(selectedId);
  const currentRange = useRef(rangeKey);
  if (currentSelection.current !== selectedId || currentRange.current !== rangeKey)
    locateToken.current++;
  currentSelection.current = selectedId;
  currentRange.current = rangeKey;

  const readable = enabled && status.value?.read === true;
  const writable = enabled && status.value?.write === true;
  const { trackDownload, downloadError } = useDownloadFeedback(readable);

  useEffect(() => {
    const value = status.value;
    if (value && !grantsEdited.current)
      setGrants({
        read: value.read,
        write: value.write,
        send: value.send,
        autoBackup: value.autoBackup,
      });
  }, [status.value]);

  const collectionsRead = useRead(
    `collections:${readable}:${collectionOffset}`,
    readable
      ? () => client.call('library.collections', { offset: collectionOffset, limit: 100 })
      : undefined,
    revision,
  );
  const collections = collectionsRead.value?.collections ?? [];
  const savedRead = useRead(
    `saved-searches:${readable}:${savedOffset}`,
    readable
      ? () =>
          client.call('library.savedSearches', {
            libraryId: status.value.id,
            offset: savedOffset,
            limit: 25,
          })
      : undefined,
    revision,
  );

  const applyDefinition = (value: CatalogQuery) => {
    try {
      checkCatalogQuery(value);
      locateToken.current++;
      setLocatedId('');
      searchEdit.current++;
      setApplied(structuredClone(value));
      setSearchDraft(value);
      setOffsets([0]);
      queryRevision.current = undefined;
      setSearchError('');
    } catch (e) {
      setSearchError(messageOf(e));
    }
  };
  const applyUnfiled = () => {
    setConfirmUnfiled(false);
    setSaved(undefined);
    setQuery('');
    setActiveQuery('');
    setCollectionFilter('');
    setTagFilter('');
    setAdvancedOpen(false);
    applyDefinition(UNFILED_QUERY);
  };
  const openSaved = async (id: string) => {
    searchEdit.current++;
    const ticket = ++savedOpen.current;
    const edit = searchEdit.current;
    try {
      const value = await client.call('library.savedSearch', {
        libraryId: status.value.id,
        searchId: id,
      });
      if (ticket !== savedOpen.current || edit !== searchEdit.current) return;
      setSaved(value);
      setSearchName(value.name);
      setSearchDraft(value.definition);
      setAdvancedOpen(true);
      applyDefinition(value.definition);
      setSearchNotice('');
    } catch (e) {
      if (ticket === savedOpen.current) setSearchError(messageOf(e));
    }
  };
  const finishSearch = async (receipt: SearchReceipt, request: PendingSearch, edit: number) => {
    writeDraft(pendingKey, '');
    setPendingSearch(undefined);
    refresh();
    if (receipt.state === 'rejected') {
      setSearchError(receipt.error?.message ?? '搜索未保存。');
    } else {
      setSearchNotice(request.kind === 'delete' ? '已移除保存搜索。' : '搜索已保存。');
      if (request.kind === 'delete') {
        setSaved((current) => (current?.id === receipt.searchId ? undefined : current));
        setConfirmDeleteSearch(false);
      } else if (request.kind === 'save') {
        setSaved((current) =>
          current?.id === receipt.searchId && receipt.revision !== undefined
            ? {
                ...current,
                revision: receipt.revision,
                name: request.input.name,
                definition: request.input.definition,
              }
            : current,
        );
        if (
          edit !== searchEdit.current ||
          request.input.name !== searchCurrent.current.name.trim() ||
          JSON.stringify(request.input.definition) !==
            JSON.stringify(searchCurrent.current.definition)
        )
          return;
        const value = await client.call('library.savedSearch', {
          libraryId: status.value.id,
          searchId: receipt.searchId,
        });
        if (edit === searchEdit.current && value.revision === receipt.revision) setSaved(value);
      }
    }
  };
  const submitSearch = async (remove = false, asNew = false) => {
    if (searchBusy || pendingSearch) return;
    const edit = searchEdit.current;
    try {
      if (!remove) checkCatalogQuery(searchDraft);
      const request: PendingSearch =
        remove && saved
          ? {
              kind: 'delete',
              input: {
                libraryId: status.value.id,
                requestId: crypto.randomUUID(),
                searchId: saved.id,
                expectedRevision: saved.revision,
              },
            }
          : {
              kind: 'save',
              input: {
                libraryId: status.value.id,
                requestId: crypto.randomUUID(),
                searchId: !asNew && saved ? saved.id : crypto.randomUUID(),
                expectedRevision: !asNew && saved ? saved.revision : 0,
                name: searchName.trim(),
                definition: structuredClone(searchDraft),
              },
            };
      if (request.kind === 'save' && !request.input.name) throw Error('请填写搜索名称。');
      setSearchBusy(true);
      setSearchError('');
      writeDraft(pendingKey, JSON.stringify(request));
      setPendingSearch(request);
      const receipt =
        request.kind === 'save'
          ? await client.call('library.saveSearch', request.input)
          : await client.call('library.deleteSavedSearch', request.input);
      await finishSearch(receipt, request, edit);
    } catch (e) {
      setSearchError(messageOf(e));
    } finally {
      setSearchBusy(false);
    }
  };
  const checkSearch = async () => {
    if (!pendingSearch || searchBusy) return;
    setSearchBusy(true);
    try {
      const result = await client.call('library.searchResult', {
        libraryId: status.value.id,
        requestId: pendingSearch.input.requestId,
      });
      if (result.outcome.state === 'notFound')
        setSearchError('尚未查到原请求结果；保留输入，请稍后核查。');
      else await finishSearch(result.outcome, pendingSearch, searchEdit.current);
    } catch (e) {
      setSearchError(messageOf(e));
    } finally {
      setSearchBusy(false);
    }
  };

  const listRead = useCatalogPage({
    reads: channel.reads,
    rangeKey: draftKey(rangeKey, String(listRound), applied ? String(revision) : ''),
    readable,
    offset,
    query: activeQuery,
    collectionId: collectionFilter,
    tag: tagFilter.trim(),
    revision,
    loadPage: locatedId
      ? async () => {
          if ((await client.call('library.status', {})).id !== status.value.id)
            throw new Error('文献库已变化，请重新核查来源。');
          const source = await channel.reads['library.get']({ sourceId: locatedId });
          if ((await client.call('library.status', {})).id !== status.value.id)
            throw new Error('文献库已变化，请重新核查来源。');
          return { sources: [source] };
        }
      : applied
        ? async () => {
            let observed = queryRevision.current;
            if (offset > 0 && observed === undefined) {
              const current = await client.call('library.status', {});
              if (current.id !== status.value.id) throw new Error('文献库已变化，请重新核查来源。');
              observed = current.revision;
            }
            return client.call('library.search', {
              libraryId: status.value.id,
              definition: applied,
              offset,
              limit: PAGE,
              ...(offset > 0 && observed !== undefined
                ? { observedLibraryRevision: observed }
                : {}),
            });
          }
        : undefined,
  });
  if (listRead.value?.libraryRevision !== undefined)
    queryRevision.current = listRead.value.libraryRevision;
  const sources =
    readable && (locatedId || applied || activeQuery === query.trim())
      ? (listRead.value?.sources ?? [])
      : [];
  useEffect(() => {
    if (locatedId && sources.some((source) => source.id === locatedId))
      selection.select(locatedId, {}, [locatedId]);
  }, [locatedId, sources, selection]);
  const catalogSelection = useMemo<CatalogSelectionSnapshot>(
    () => ({
      libraryId: status.value.id,
      range: applied
        ? {
            kind: 'structured',
            definition: applied,
            libraryRevision: queryRevision.current ?? status.value.revision,
            offset,
            limit: PAGE,
            ...(saved && JSON.stringify(saved.definition) === JSON.stringify(applied)
              ? { savedSearch: { id: saved.id, revision: saved.revision } }
              : {}),
          }
        : {
            query: activeQuery,
            collectionId: collectionFilter || null,
            tag: tagFilter.trim(),
            offset,
            limit: PAGE,
          },
      primarySourceId: selected.primaryId,
      items: selected.selectedIds.flatMap((sourceId) => {
        const source = sources.find((item) => item.id === sourceId);
        return source ? [{ sourceId, observedRevision: source.revision }] : [];
      }),
    }),
    [
      status.value.id,
      status.value.revision,
      applied,
      saved,
      activeQuery,
      collectionFilter,
      tagFilter,
      offset,
      selected,
      sources,
    ],
  );
  useEffect(() => {
    if (
      !readable ||
      fulltextMode ||
      locatedId ||
      !listRead.value ||
      (!applied && query.trim() !== activeQuery) ||
      catalogSelection.items.length !== selected.selectedIds.length
    )
      contributeSelection('library');
    else contributeSelection('library', { selections: [], catalogSelection });
  }, [
    catalogSelection,
    readable,
    listRead.value,
    query,
    activeQuery,
    applied,
    selected.selectedIds.length,
    contributeSelection,
    fulltextMode,
    locatedId,
  ]);
  useEffect(() => () => contributeSelection('library'), [contributeSelection]);
  useEffect(() => {
    if (!readable || (listRead.value && (locatedId || applied || activeQuery === query.trim())))
      selection.reconcile(sources.map((source) => source.id));
  }, [readable, listRead.value, locatedId, applied, activeQuery, query, selection, sources]);
  const visibleSelectedId = sources.some((source) => source.id === selectedId) ? selectedId : '';

  const detailRead = useCatalogDetail(channel.reads, readable, visibleSelectedId, revision);
  const detail = readable ? detailRead.value : undefined;

  const historyRead = useRead(
    `history:${readable}:${selectedId}:${historyOffset}`,
    readable && selectedId && historyOpen
      ? () =>
          client.call('library.history', {
            sourceId: selectedId,
            offset: historyOffset,
            limit: PAGE,
          })
      : undefined,
    revision,
  );

  const batchesRead = useRead(
    `batches:${readable}:${batchOffset}`,
    readable
      ? () => client.call('library.batches', { offset: batchOffset, limit: PAGE })
      : undefined,
    revision,
  );

  const batchRead = useRead(
    `batch:${readable}:${batchId}:${entryOffset}`,
    readable && batchId
      ? () => client.call('library.batch', { batchId, offset: entryOffset, limit: PAGE })
      : undefined,
    revision + poll,
  );
  const batch = batchRead.value?.batch;

  const backupsRead = useRead(
    `backups:${readable}`,
    readable ? () => client.call('library.backups', {}) : undefined,
    revision,
  );

  // 只轮询仍在执行的批次；完成或中断后自动停止。
  useEffect(() => {
    if (!batch) return;
    if (batch.state !== 'queued' && batch.state !== 'running') return;
    const timer = setTimeout(() => setPoll((value) => value + 1), 800);
    return () => clearTimeout(timer);
  }, [batch]);

  const navigateRelated = async (sourceId: string) => {
    const token = ++locateToken.current;
    const origin = selectedId;
    if ((await client.call('library.status', {})).id !== status.value.id)
      throw new Error('文献库已变化，请重新核查来源。');
    await client.call('library.get', { sourceId });
    if ((await client.call('library.status', {})).id !== status.value.id)
      throw new Error('文献库已变化，请重新核查来源。');
    if (!mounted.current || token !== locateToken.current || currentSelection.current !== origin)
      return;
    setLocatedId(sourceId);
  };

  const run = async (action: () => Promise<unknown>) => {
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(messageOf(reason));
    }
  };

  /** 批次回执接入既有批次结果区；题录摄取与本地材料摄取共用。 */
  const applyBatch = (batch: LibraryBatch) => {
    setBatchId(batch.id);
    setEntryOffsets([0]);
    refresh();
  };

  const createCollection = () =>
    run(async () => {
      await client.call('library.saveCollection', {
        name: collectionName.trim(),
        ...(parentId ? { parentId } : {}),
      });
      setCollectionName('');
      refresh();
    });

  const resumeBatch = () =>
    run(async () => {
      await client.call('library.resume', { batchId });
      refresh();
    });

  const toggled = (ids: readonly string[], id: string): string[] =>
    ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];

  return (
    <section className="library-tab" aria-label="文献库">
      {[
        ...new Set([
          error,
          downloadError,
          status.error,
          collectionsRead.error,
          detailRead.error,
          batchesRead.error,
          batchRead.error,
          backupsRead.error,
        ]),
      ]
        .filter(Boolean)
        .map((message) => (
          <p key={message} className="business-error" role="alert">
            {message}
          </p>
        ))}

      <div className="library-top-bar">
        <div className="library-mode-bar">
          <div className="segmented">
            <button
              className="btn btn-sm"
              type="button"
              aria-pressed={!fulltextMode}
              onClick={() => {
                setFulltextMode(false);
                writeDraft(draftKey(scope, 'search-mode'), 'catalog');
              }}
            >
              题录查找
            </button>
            <button
              className="btn btn-sm"
              type="button"
              aria-pressed={fulltextMode}
              onClick={() => {
                setFulltextMode(true);
                writeDraft(draftKey(scope, 'search-mode'), 'fulltext');
              }}
            >
              正文查找
            </button>
          </div>
        </div>
        {!fulltextMode ? (
          <LibraryToolbar
            structured={!!applied || !!locatedId}
            query={query}
            onQueryChange={(value) => {
              setQuery(value);
              setOffsets([0]);
            }}
            collectionId={collectionFilter}
            collections={collections}
            onCollectionChange={(value) => {
              setCollectionFilter(value);
              setOffsets([0]);
            }}
            tag={tagFilter}
            onTagChange={(value) => {
              setTagFilter(value);
              setOffsets([0]);
            }}
            currentPage={locatedId ? 1 : offsets.length}
            hasNext={!locatedId && listRead.value?.nextOffset !== undefined}
            onPrevious={() => {
              if (!locatedId) setOffsets((current) => current.slice(0, -1));
            }}
            onNext={() => {
              if (locatedId) return;
              const next = listRead.value?.nextOffset;
              if (next !== undefined) setOffsets((current) => [...current, next]);
            }}
            onNewEntry={() => {
              setManagementOpen(true);
              if (management.current) management.current.hidden = false;
              if (manualForm.current) manualForm.current.open = true;
              titleInput.current?.focus();
            }}
            citationActions={
              <>
                <LibraryCitationActions
                  client={client}
                  scope={scope}
                  libraryId={status.value.id}
                  selection={catalogSelection.items.map((item) => ({
                    sourceId: item.sourceId,
                    revision: item.observedRevision,
                  }))}
                  sources={sources}
                  enabled={enabled}
                  readable={readable}
                  writable={writable}
                  onChanged={refresh}
                />
                <LibraryOrganizationActions
                  client={client}
                  scope={scope}
                  libraryId={status.value.id}
                  selection={catalogSelection.items}
                  sources={sources}
                  enabled={enabled}
                  readable={readable}
                  writable={writable}
                  onChanged={refresh}
                />
              </>
            }
            managementId={managementId}
            managementOpen={managementOpen}
            onToggleManagement={() => setManagementOpen((open) => !open)}
            readable={readable}
          />
        ) : null}
      </div>
      {fulltextMode ? (
        <FulltextSearch
          client={client}
          libraryId={status.value.id}
          scope={scope}
          revision={revision}
          readable={readable}
          writable={writable}
          sourceIds={selected.selectedIds}
          onOpenResource={onOpenResource}
          onOpenNote={onOpenNote}
        />
      ) : null}
      <div className="library-catalog-view" hidden={fulltextMode}>
        <div className="library-utility-strip">
          <section aria-label="题录搜索" className="catalog-search">
            <div className="library-utility-triggers">
              <button
                type="button"
                className="library-pill-trigger"
                aria-expanded={advancedOpen}
                onClick={() => {
                  if (
                    !advancedOpen &&
                    !applied &&
                    !searchDraft.where &&
                    !searchDraft.quickText &&
                    !searchDraft.sort
                  ) {
                    const conditions: NonNullable<CatalogQuery['where']>[] = [];
                    if (collectionFilter)
                      conditions.push({
                        field: 'collectionId',
                        operator: 'has',
                        value: collectionFilter,
                      });
                    if (tagFilter.trim())
                      conditions.push({ field: 'tag', operator: 'has', value: tagFilter.trim() });
                    setSearchDraft({
                      version: 1,
                      ...(activeQuery ? { quickText: activeQuery } : {}),
                      ...(conditions.length ? { where: { kind: 'all', conditions } } : {}),
                    });
                  }
                  setAdvancedOpen((value) => !value);
                }}
              >
                高级搜索
              </button>
              {applied ? (
                <button
                  type="button"
                  className="library-pill-trigger library-pill-trigger--active"
                  onClick={() => {
                    searchEdit.current++;
                    setApplied(undefined);
                    setSaved(undefined);
                    setOffsets([0]);
                    setQuery('');
                    setCollectionFilter('');
                    setTagFilter('');
                  }}
                >
                  清除高级条件
                </button>
              ) : null}
            </div>
            {confirmUnfiled ? (
              <ConfirmAction
                description="应用未分类预设将替换尚未应用的查询条件。"
                confirmLabel="应用未分类预设"
                busy={false}
                onConfirm={applyUnfiled}
                onCancel={() => setConfirmUnfiled(false)}
              />
            ) : null}
            <div className="library-drawer-panel" hidden={!advancedOpen}>
              <p className="empty-hint">仅查询题录字段及登记状态，不检索正文。</p>
              <CatalogSearchEditor
                value={searchDraft}
                onChange={(value) => {
                  searchEdit.current++;
                  setSearchDraft(value);
                }}
                onApply={applyDefinition}
                collections={collections}
                disabled={!readable}
                error={searchError}
              />
              <div className="ui-form">
                <label>
                  搜索名称
                  <input
                    aria-label="搜索名称"
                    value={searchName}
                    maxLength={200}
                    onChange={(event) => {
                      searchEdit.current++;
                      setSearchName(event.target.value);
                    }}
                  />
                </label>
              </div>
              <div className="ui-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!status.value.write || searchBusy || !!pendingSearch}
                  onClick={() => void submitSearch(false, true)}
                >
                  保存为新搜索
                </button>
                {saved ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!status.value.write || searchBusy || !!pendingSearch}
                      onClick={() => void submitSearch()}
                    >
                      保存搜索更正
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!status.value.write || searchBusy || !!pendingSearch}
                      onClick={() => setConfirmDeleteSearch(true)}
                    >
                      删除保存搜索
                    </button>
                  </>
                ) : null}
                {pendingSearch ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={searchBusy}
                    onClick={() => void checkSearch()}
                  >
                    核查搜索保存结果
                  </button>
                ) : null}
              </div>
              {!status.value.write ? (
                <p className="empty-hint">可查询题录；保存搜索需授权库写入。</p>
              ) : null}
              {pendingSearch ? <p role="status">搜索操作等待核查，保留原请求及输入。</p> : null}
              {searchNotice ? <p role="status">{searchNotice}</p> : null}
              {confirmDeleteSearch ? (
                <ConfirmAction
                  description="只移除这个保存搜索，不删除任何文献或材料。"
                  confirmLabel="确认删除保存搜索"
                  busy={searchBusy}
                  onConfirm={() => submitSearch(true)}
                  onCancel={() => setConfirmDeleteSearch(false)}
                />
              ) : null}
            </div>
          </section>

          <TrashSection
            client={client}
            libraryId={status.value.id}
            readable={readable}
            writable={writable}
            tick={revision}
          />

          <details className="library-utility-drawer">
            <summary>独立笔记</summary>
            <div className="library-drawer-panel">
              <ReadingSection
                client={client}
                libraryId={status.value.id}
                sourceId={null}
                enabled={enabled}
                readable={readable}
                writable={writable}
                tick={revision}
                onOpenNote={onOpenNote}
              />
            </div>
          </details>

          <details
            className="library-utility-drawer"
            onToggle={(event) => setIndependentAttachmentsOpen(event.currentTarget.open)}
          >
            <summary>独立附件</summary>
            {independentAttachmentsOpen && !fulltextMode ? (
              <div className="library-drawer-panel">
                <AttachmentsPanel
                  client={client}
                  libraryId={status.value.id}
                  enabled={enabled}
                  readable={readable}
                  writable={writable}
                  sourceId={null}
                  tick={revision}
                  onBatch={applyBatch}
                  onOpenResource={onOpenResource}
                  trackDownload={trackDownload}
                />
              </div>
            ) : null}
          </details>
        </div>

        {batch ? (
          <p className="library-batch-banner" role="status" aria-label="批次进度">
            {BATCH_STATE[batch.state]} · 已处理 {batch.processed}/{batch.total} · 失败{' '}
            {batch.failed}
            {batch.error ? ` · 中断原因 ${batch.error.message}` : ''}
          </p>
        ) : null}
        {restored ? (
          <p role="status" aria-label="恢复结果">
            {restored}
          </p>
        ) : null}
        {listRead.error ? (
          <p className="business-error" role="alert">
            {listRead.error}
          </p>
        ) : null}
        {!listRead.value ? (
          <p className="empty-hint">{readable ? '正在读取题录…' : '需先授权库读取。'}</p>
        ) : null}
        {listRead.value && !sources.length ? <p className="empty-hint">没有匹配的题录</p> : null}
        <div
          className="library-management"
          id={managementId}
          ref={management}
          hidden={!managementOpen}
        >
          <fieldset className="project-controls" disabled={!enabled}>
            <legend>摄取批次</legend>
            <details>
              <summary>本地材料摄取</summary>
              <AttachmentImport
                client={client}
                enabled={enabled}
                writable={writable}
                onBatch={applyBatch}
                onError={setError}
              />
            </details>
            <ul>
              {(batchesRead.value?.batches ?? []).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="btn"
                    aria-label={`查看批次 ${item.createdAt}`}
                    aria-pressed={item.id === batchId}
                    onClick={() => {
                      setBatchId(item.id);
                      setEntryOffsets([0]);
                    }}
                  >
                    {item.createdAt} · {BATCH_STATE[item.state]} · {item.processed}/{item.total}
                  </button>
                </li>
              ))}
            </ul>
            <div className="file-view-controls">
              <button
                type="button"
                className="btn"
                disabled={!readable || batchOffsets.length < 2}
                onClick={() => setBatchOffsets((current) => current.slice(0, -1))}
              >
                上一页批次
              </button>
              <button
                type="button"
                className="btn"
                disabled={!readable || batchesRead.value?.nextOffset === undefined}
                onClick={() => {
                  const next = batchesRead.value?.nextOffset;
                  if (next !== undefined) setBatchOffsets((current) => [...current, next]);
                }}
              >
                下一页批次
              </button>
            </div>
            {batch ? (
              <>
                <p>
                  {batch.kind === 'files' ? '文件摄取' : '题录摄取'} · {batch.createdAt} · 版本{' '}
                  {batch.version}
                </p>
                {batch.warnings?.length ? (
                  <section aria-label="批次警告">
                    <p>转换报告了以下格式损失：</p>
                    <ul>
                      {batch.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                <ul>
                  {(batchRead.value?.entries ?? []).map((entry) => (
                    <li key={entry.index}>
                      第 {entry.index + 1} 条 · {ENTRY_STATE[entry.state] ?? '状态未读取'}
                      {entry.conflicts.length ? ` · ${entry.conflicts.length} 个字段冲突` : ''}
                      {entry.error ? ` · ${entry.error.message}` : ''}
                      {candidateLabel(batch.kind, entry.candidate)}
                    </li>
                  ))}
                </ul>
                <div className="file-view-controls">
                  <button
                    type="button"
                    className="btn"
                    disabled={!readable || entryOffsets.length < 2}
                    onClick={() => setEntryOffsets((current) => current.slice(0, -1))}
                  >
                    上一页批次结果
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={!readable || batchRead.value?.nextOffset === undefined}
                    onClick={() => {
                      const next = batchRead.value?.nextOffset;
                      if (next !== undefined) setEntryOffsets((current) => [...current, next]);
                    }}
                  >
                    下一页批次结果
                  </button>
                  {batch.state === 'interrupted' ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={!writable}
                      onClick={() => void resumeBatch()}
                    >
                      接续未执行项
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
          </fieldset>

          <fieldset className="project-controls" disabled={!enabled}>
            {channel.writes?.['library.ingest'] ? (
              <CatalogIngest
                ingest={channel.writes['library.ingest']}
                scope={scope}
                drafts={drafts}
                writable={writable}
                manualForm={manualForm}
                titleRef={titleInput}
                formats={['bibtex', 'ris']}
                legacyDraft={() => readDraft(draftKey(directory, 'library', 'import'))}
                onBatch={applyBatch}
                onError={setError}
              />
            ) : null}

            <details>
              <summary>集合</summary>
              <label>
                集合名称
                <input
                  aria-label="集合名称"
                  value={collectionName}
                  onChange={(event) => setCollectionName(event.target.value)}
                />
              </label>
              <label>
                父集合
                <select
                  aria-label="父集合"
                  value={parentId}
                  onChange={(event) => setParentId(event.target.value)}
                >
                  <option value="">无父集合</option>
                  {parentId && !collections.some((item) => item.id === parentId) ? (
                    <option value={parentId}>所选父集合（名称未读取）</option>
                  ) : null}
                  {collections.map((collection) => (
                    <option key={collection.id} value={collection.id}>
                      {collection.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn"
                disabled={!writable || !collectionName.trim()}
                onClick={() => void createCollection()}
              >
                创建集合
              </button>
              <ul>
                {collections.map((collection) => (
                  <li key={collection.id}>
                    {collection.name}
                    {collection.parentId
                      ? `（父集合 ${collections.find((item) => item.id === collection.parentId)?.name ?? '名称未读取'}）`
                      : ''}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="btn"
                disabled={collectionOffsets.length < 2}
                onClick={() => setCollectionOffsets((current) => current.slice(0, -1))}
              >
                上一页集合
              </button>
              <button
                type="button"
                className="btn"
                disabled={collectionsRead.value?.nextOffset === undefined}
                onClick={() => {
                  const next = collectionsRead.value?.nextOffset;
                  if (next !== undefined) setCollectionOffsets((current) => [...current, next]);
                }}
              >
                下一页集合
              </button>
            </details>

            <details>
              <summary>文献库授权与备份</summary>
              <p role="status" aria-label="库状态">
                {readable
                  ? writable
                    ? '文献库可读取，可写入'
                    : '文献库可读取，当前只读'
                  : '文献库尚未授权读取'}
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={grants.read}
                  onChange={(event) => editGrant('read', event.target.checked)}
                />
                读取库
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={grants.write}
                  onChange={(event) => editGrant('write', event.target.checked)}
                />
                写入库
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={grants.send}
                  onChange={(event) => editGrant('send', event.target.checked)}
                />
                发送文献材料到模型
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={grants.autoBackup}
                  onChange={(event) => editGrant('autoBackup', event.target.checked)}
                />
                自动备份
              </label>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void run(async () => {
                    const result = await client.call('library.grant', grants);
                    grantsEdited.current = false;
                    setGrants({
                      read: result.read,
                      write: result.write,
                      send: result.send,
                      autoBackup: result.autoBackup,
                    });
                    refresh();
                  })
                }
              >
                保存库授权
              </button>
              <button
                type="button"
                className="btn"
                disabled={!readable}
                onClick={() =>
                  void run(async () => {
                    await client.call('library.backup', {});
                    refresh();
                  })
                }
              >
                立即备份
              </button>
              <label>
                独立恢复目录
                <input
                  aria-label="独立恢复目录"
                  value={destination}
                  onChange={(event) => setDestination(event.target.value)}
                />
              </label>
              {(backupsRead.value ?? []).map((backup) => {
                const exclusions = backup.exclusions ?? [];
                return (
                  <div key={backup.id}>
                    <span>
                      {backup.createdAt} ·{' '}
                      {backup.scope === 'catalog-and-managed-files'
                        ? '题录及托管材料'
                        : '仅题录数据库'}
                    </span>{' '}
                    <button
                      type="button"
                      className="btn"
                      aria-label={`恢复备份 ${backup.createdAt}`}
                      disabled={!readable || !destination.trim()}
                      onClick={() =>
                        void run(async () => {
                          const copy = await client.call('library.restore', {
                            backupId: backup.id,
                            destination: destination.trim(),
                          });
                          setRestored(`副本目录：${copy.directory}`);
                        })
                      }
                    >
                      恢复此副本
                    </button>
                    {exclusions.length ? (
                      <ul>
                        {exclusions.map((exclusion) => (
                          <li
                            key={
                              'attachmentId' in exclusion
                                ? `attachment:${exclusion.attachmentId}`
                                : 'noteId' in exclusion
                                  ? `note:${exclusion.noteId}:${exclusion.file}`
                                  : `analysis:${exclusion.analysisId}:${exclusion.file}`
                            }
                          >
                            {'attachmentId' in exclusion
                              ? '附件资料未纳入：'
                              : 'noteId' in exclusion
                                ? '笔记正文未纳入：'
                                : '分析正文未纳入：'}
                            {EXCLUSION_REASON[exclusion.reason] ?? '原因未读取'}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </details>
          </fieldset>
        </div>
        <div className="library-content">
          <div className="library-search-navigation">
            <CollectionNavigation
              client={client}
              libraryId={status.value.id}
              readable={readable}
              writable={writable}
              scope={scope}
              enabled={readable}
              revision={revision}
              selectedId={collectionFilter}
              currentView={
                locatedId
                  ? 'other'
                  : applied
                    ? applied.where?.field === 'collectionId' &&
                      applied.where.operator === 'exists' &&
                      applied.where.value === false &&
                      !applied.quickText
                      ? 'unfiled'
                      : 'other'
                    : collectionFilter
                      ? 'collection'
                      : 'all'
              }
              onUnfiled={() => {
                const baseline = applied ?? { version: 1 };
                if (JSON.stringify(searchDraft) !== JSON.stringify(baseline)) {
                  setAdvancedOpen(true);
                  setConfirmUnfiled(true);
                } else applyUnfiled();
              }}
              onSelect={(id) => {
                setConfirmUnfiled(false);
                locateToken.current++;
                setLocatedId('');
                searchEdit.current++;
                setApplied(undefined);
                setSaved(undefined);
                setCollectionFilter(id);
                setOffsets([0]);
              }}
            />
            <SavedSearchNavigation
              searches={savedRead.value?.searches ?? []}
              {...(saved ? { selectedId: saved.id } : {})}
              loading={!savedRead.value && !savedRead.error}
              error={savedRead.error}
              onOpen={(id) => void openSaved(id)}
              {...(savedRead.value?.nextOffset !== undefined
                ? { onMore: () => setSavedOffset(savedRead.value?.nextOffset ?? 0) }
                : {})}
            />
            {savedOffset > 0 ? (
              <button type="button" className="btn btn-sm" onClick={() => setSavedOffset(0)}>
                返回首批保存搜索
              </button>
            ) : null}
          </div>
          <div className="library-list-pane">
            {locatedId ? (
              <section className="ui-actions" aria-label="相关文献定位">
                <span>单条定位：{sources[0]?.metadata.title ?? '正在读取…'}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    locateToken.current++;
                    queryRevision.current = undefined;
                    setListRound((value) => value + 1);
                    setLocatedId('');
                  }}
                >
                  返回原列表
                </button>
              </section>
            ) : null}
            <CatalogItemList
              entries={sources}
              selection={selection}
              scope={scope}
              rangeKey={rangeKey}
              drafts={drafts}
            />
          </div>
          <PublishLibraryDetails contribution={details}>
            <div className="library-detail-pane">
              <p className="catalog-selection-summary" role="status" aria-label="文献选择概况">
                已选 {catalogSelection.items.length} 项 · 主选：{detail?.metadata.title ?? '无'}
              </p>
              <CatalogItemPane
                libraryId={status.value.id}
                entry={detail ?? null}
                client={client}
                enabled={enabled}
                readable={readable}
                writable={writable}
                tick={revision}
                onBatch={applyBatch}
                onOpenResource={onOpenResource}
                trackDownload={trackDownload}
                onOpenNote={onOpenNote}
                onOpenAnalysis={onOpenAnalysis}
                metadata={
                  detail ? (
                    <MetadataEditor
                      key={detail.id}
                      detail={detail}
                      scope={scope}
                      drafts={drafts}
                      enabled={enabled}
                      readable={readable}
                      writable={writable}
                      update={channel.writes?.['library.update']}
                      refresh={refresh}
                      exportCsl
                      legacyDraft={() =>
                        readDraft(draftKey(directory, 'library', 'metadata', detail.id))
                      }
                      organization={({
                        collectionIds,
                        relatedIds,
                        changeCollections,
                        changeRelated,
                      }) => (
                        <>
                          <fieldset>
                            <legend>集合</legend>
                            {collections.map((collection) => (
                              <label key={collection.id}>
                                <input
                                  type="checkbox"
                                  checked={collectionIds.includes(collection.id)}
                                  onChange={() =>
                                    changeCollections(toggled(collectionIds, collection.id))
                                  }
                                />
                                集合 {collection.name}
                              </label>
                            ))}
                          </fieldset>
                          <RelatedItemsSection
                            key={`${status.value.id}:${detail.id}`}
                            client={client}
                            libraryId={status.value.id}
                            source={detail}
                            chosenIds={relatedIds}
                            revision={revision}
                            readable={readable}
                            writable={writable}
                            onChange={changeRelated}
                            onNavigate={navigateRelated}
                          />
                        </>
                      )}
                      actions={
                        <button
                          type="button"
                          className="btn"
                          disabled={!readable}
                          onClick={() => setHistoryOpen((value) => !value)}
                        >
                          {historyOpen ? '收起历史' : '查看历史'}
                        </button>
                      }
                    >
                      <CatalogOriginalActions
                        key={detail.id}
                        client={client}
                        scope={scope}
                        libraryId={status.value.id}
                        sourceId={detail.id}
                        revision={detail.revision}
                        single={catalogSelection.items.length === 1}
                        readable={readable}
                        writable={writable}
                        onCommitted={refresh}
                      />
                      {historyOpen ? (
                        <>
                          {historyRead.error ? (
                            <p className="business-error" role="alert">
                              {historyRead.error}
                            </p>
                          ) : null}
                          <ul>
                            {(historyRead.value?.sources ?? []).map((snapshot) => (
                              <li key={snapshot.revision}>
                                {snapshot.metadata.title} · {snapshot.updatedAt}
                              </li>
                            ))}
                          </ul>
                          <div className="file-view-controls">
                            <button
                              type="button"
                              className="btn"
                              disabled={!readable || historyOffsets.length < 2}
                              onClick={() => setHistoryOffsets((current) => current.slice(0, -1))}
                            >
                              上一页历史
                            </button>
                            <button
                              type="button"
                              className="btn"
                              disabled={!readable || historyRead.value?.nextOffset === undefined}
                              onClick={() => {
                                const next = historyRead.value?.nextOffset;
                                if (next !== undefined)
                                  setHistoryOffsets((current) => [...current, next]);
                              }}
                            >
                              下一页历史
                            </button>
                          </div>
                        </>
                      ) : null}
                    </MetadataEditor>
                  ) : null
                }
              />
            </div>
          </PublishLibraryDetails>
        </div>
      </div>
    </section>
  );
}
