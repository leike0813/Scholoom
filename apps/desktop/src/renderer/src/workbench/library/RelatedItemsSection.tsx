import type { KernelClient } from '@scholoom/client';
import type { LibraryOutputs, LibrarySource, TrashRecord } from '@scholoom/protocol';
import { strings } from '@scholoom/protocol/library';
import { useEffect, useRef, useState } from 'react';
import { useLibraryRead } from '@scholoom/library-ui/workbench';

const PAGE = 25;
const LIMIT = strings.maxItems;

type RelationEntry =
  | { id: string; kind: 'source'; source: LibrarySource }
  | { id: string; kind: 'hidden' }
  | { id: string; kind: 'purged'; title: string }
  | { id: string; kind: 'missing' }
  | { id: string; kind: 'error'; message: string };

type RelationPage = { entries: RelationEntry[] };
type CandidateSearch = {
  active: boolean;
  attempt: number;
  offsets: number[];
  query: string;
};

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : '读取相关文献失败，请核查当前状态。';

const codeOf = (error: unknown): string | undefined => {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
};

/** list/get do not accept a library id, so status brackets detect a rebind across each page read. */
function useScopedRead<T>(
  client: KernelClient,
  libraryId: string,
  key: string,
  load: (() => Promise<T>) | undefined,
): { value: T | undefined; error: string; loading: boolean } {
  const confirm = async () => {
    const status = await client.call('library.status', {});
    if (status.id !== libraryId) throw new Error('文献库已变化，请重新核查相关文献。');
    if (!status.read) throw new Error('文献库读取尚未授权。');
  };
  const read = useLibraryRead(
    key,
    load
      ? async () => {
          await confirm();
          try {
            return await load();
          } finally {
            await confirm();
          }
        }
      : undefined,
  );
  return {
    value: load ? read.value : undefined,
    error: load ? read.error : '',
    loading: !!load && !read.value && !read.error,
  };
}

async function readRelatedPage(
  client: KernelClient,
  libraryId: string,
  ids: readonly string[],
): Promise<RelationPage> {
  const sources = await Promise.all(
    ids.map(async (id) => {
      try {
        return { id, source: await client.call('library.get', { sourceId: id }) };
      } catch (error) {
        return { id, error };
      }
    }),
  );
  const histories = new Map<string, { record: TrashRecord | undefined; error?: unknown }>();
  await Promise.all(
    sources.map(async (item) => {
      if ('source' in item || codeOf(item.error) !== 'objectDeleted') return;
      try {
        const page = await client.call('library.trashHistory', {
          libraryId,
          target: { kind: 'source', id: item.id },
          offset: 0,
          limit: 1,
        });
        histories.set(item.id, { record: page.records[0] });
      } catch (error) {
        histories.set(item.id, { record: undefined, error });
      }
    }),
  );

  return {
    entries: sources.map((item): RelationEntry => {
      if ('source' in item) return { id: item.id, kind: 'source', source: item.source };
      const code = codeOf(item.error);
      if (code === 'notFound') return { id: item.id, kind: 'missing' };
      if (code !== 'objectDeleted') {
        return { id: item.id, kind: 'error', message: messageOf(item.error) };
      }
      const history = histories.get(item.id);
      if (!history) return { id: item.id, kind: 'error', message: '删除状态未取得，请核查。' };
      if (history.error) return { id: item.id, kind: 'error', message: messageOf(history.error) };
      const record = history.record;
      if (record?.state === 'trashed' || record?.state === 'purging') {
        return { id: item.id, kind: 'hidden' };
      }
      if (record?.state === 'purged') {
        return { id: item.id, kind: 'purged', title: record.title };
      }
      return { id: item.id, kind: 'error', message: '删除状态未取得，请核查。' };
    }),
  };
}

export function RelatedItemsSection({
  client,
  libraryId,
  source,
  chosenIds,
  revision,
  readable,
  writable,
  onChange,
  onNavigate,
}: {
  client: KernelClient;
  libraryId: string;
  source: LibrarySource;
  chosenIds: readonly string[];
  revision: number;
  readable: boolean;
  writable: boolean;
  onChange: (ids: string[]) => void;
  onNavigate: (sourceId: string) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [relationOffset, setRelationOffset] = useState(0);
  const [relationReload, setRelationReload] = useState(0);
  const [candidateText, setCandidateText] = useState('');
  const [candidateSearch, setCandidateSearch] = useState<CandidateSearch>({
    active: false,
    attempt: 0,
    offsets: [0],
    query: '',
  });
  const [selectionError, setSelectionError] = useState('');
  const [actionError, setActionError] = useState('');
  const [navigating, setNavigating] = useState('');
  const navigation = useRef(0);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      navigation.current++;
    };
  }, []);

  const uniqueChosen = [...new Set(chosenIds)].filter((id) => id !== source.id);
  const lastOffset = Math.max(0, Math.floor((uniqueChosen.length - 1) / PAGE) * PAGE);
  const relationPageOffset = Math.min(relationOffset, lastOffset);
  const relationIds = uniqueChosen.slice(relationPageOffset, relationPageOffset + PAGE);
  const relationRead = useScopedRead(
    client,
    libraryId,
    `related:${libraryId}:${expanded}:${readable}:${source.id}:${revision}:${relationReload}:${relationPageOffset}:${relationIds.join(',')}`,
    expanded && readable && relationIds.length
      ? () => readRelatedPage(client, libraryId, relationIds)
      : undefined,
  );
  const relationEntries =
    relationRead.value?.entries.filter((entry) => entry.kind !== 'hidden') ?? [];

  const candidateOffset = candidateSearch.offsets.at(-1) ?? 0;
  const candidateRead = useScopedRead<LibraryOutputs['library.list']>(
    client,
    libraryId,
    `related-search:${libraryId}:${expanded}:${readable}:${candidateSearch.active}:${candidateSearch.query}:${candidateOffset}:${revision}:${candidateSearch.attempt}`,
    expanded && readable && candidateSearch.active
      ? () =>
          client.call('library.list', {
            ...(candidateSearch.query ? { query: candidateSearch.query } : {}),
            offset: candidateOffset,
            limit: PAGE,
          })
      : undefined,
  );
  const candidates: LibraryOutputs['library.list']['sources'] = candidateRead.value?.sources ?? [];

  const updateSelection = (id: string, selected: boolean) => {
    if (!writable || id === source.id) return;
    setSelectionError('');
    const includes = uniqueChosen.includes(id);
    if (selected) {
      if (includes) return;
      if (uniqueChosen.length >= LIMIT) {
        setSelectionError('相关文献最多关联 100 项；请先取消一项再添加。');
        return;
      }
      onChange([...uniqueChosen, id]);
      return;
    }
    if (includes) onChange(uniqueChosen.filter((chosen) => chosen !== id));
  };

  const navigate = async (id: string) => {
    if (!readable || !source.relatedIds.includes(id) || navigating) return;
    const token = ++navigation.current;
    setActionError('');
    setNavigating(id);
    try {
      const status = await client.call('library.status', {});
      if (!live.current || token !== navigation.current) return;
      if (status.id !== libraryId) throw new Error('文献库已变化，请重新核查相关文献。');
      await onNavigate(id);
    } catch (error) {
      if (live.current && token === navigation.current) setActionError(messageOf(error));
    } finally {
      if (live.current && token === navigation.current) setNavigating('');
    }
  };

  return (
    <section className="catalog-section" aria-label="相关文献">
      <details
        id="section-related"
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary>相关文献</summary>
        {!expanded ? null : !readable ? (
          <p className="empty-hint">需先授权库读取。</p>
        ) : (
          <div className="ui-form">
            {selectionError ? (
              <p className="business-error" role="alert">
                {selectionError}
              </p>
            ) : null}
            {actionError ? (
              <p className="business-error" role="alert">
                {actionError}
              </p>
            ) : null}
            {!writable ? (
              <p className="empty-hint">只读访问；可浏览和定位已保存的相关文献。</p>
            ) : null}

            {relationIds.length ? (
              <fieldset>
                <legend>已关联文献</legend>
                {relationRead.loading ? (
                  <p role="status">正在读取相关文献…</p>
                ) : relationRead.error ? (
                  <div>
                    <p className="business-error" role="alert">
                      {relationRead.error}
                    </p>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setRelationReload((value) => value + 1)}
                    >
                      重新读取相关文献
                    </button>
                  </div>
                ) : relationEntries.length ? (
                  <ul>
                    {relationEntries.map((entry) => {
                      if (entry.kind === 'source') {
                        const saved = source.relatedIds.includes(entry.id);
                        const title = entry.source.metadata.title || '无题名文献';
                        return (
                          <li key={entry.id}>
                            <div className="ui-actions">
                              <label>
                                <input
                                  type="checkbox"
                                  checked
                                  disabled={!writable}
                                  aria-label={`相关文献 ${title}`}
                                  onChange={() => updateSelection(entry.id, false)}
                                />
                                <span>{title}</span>
                              </label>
                              {saved ? (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  aria-label={`定位相关文献 ${title}`}
                                  aria-busy={navigating === entry.id}
                                  disabled={!!navigating}
                                  onClick={() => void navigate(entry.id)}
                                >
                                  定位
                                </button>
                              ) : (
                                <span className="empty-hint">未保存</span>
                              )}
                            </div>
                          </li>
                        );
                      }
                      if (entry.kind === 'purged') {
                        return (
                          <li key={entry.id}>
                            <p>{entry.title || '已永久删除的文献'}</p>
                            <p className="business-error">该相关文献已永久删除。</p>
                            {writable ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label={`移除已永久删除的相关文献 ${entry.title}`}
                                onClick={() => updateSelection(entry.id, false)}
                              >
                                移除关联
                              </button>
                            ) : null}
                          </li>
                        );
                      }
                      if (entry.kind === 'missing') {
                        return (
                          <li key={entry.id}>
                            <p className="business-error">相关文献来源待核查。</p>
                            {writable ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label="移除待核查的相关文献"
                                onClick={() => updateSelection(entry.id, false)}
                              >
                                移除关联
                              </button>
                            ) : null}
                          </li>
                        );
                      }
                      return (
                        <li key={entry.id}>
                          <p className="business-error" role="alert">
                            {entry.message}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="empty-hint">本页没有可显示的相关文献。</p>
                )}
                <div className="ui-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={relationPageOffset === 0}
                    onClick={() => setRelationOffset(Math.max(0, relationPageOffset - PAGE))}
                  >
                    上一页相关文献
                  </button>
                  <span>第 {relationPageOffset / PAGE + 1} 页</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={relationPageOffset + PAGE >= uniqueChosen.length}
                    onClick={() => setRelationOffset(relationPageOffset + PAGE)}
                  >
                    下一页相关文献
                  </button>
                </div>
              </fieldset>
            ) : (
              <p className="empty-hint">还没有相关文献。</p>
            )}

            <form
              className="ui-form"
              onSubmit={(event) => {
                event.preventDefault();
                setCandidateSearch((current) => ({
                  active: true,
                  attempt: current.attempt + 1,
                  offsets: [0],
                  query: candidateText.trim(),
                }));
              }}
            >
              <label>
                查找相关文献
                <input
                  aria-label="相关文献查找"
                  maxLength={200}
                  disabled={!readable}
                  value={candidateText}
                  onChange={(event) => setCandidateText(event.target.value)}
                />
              </label>
              <div className="ui-actions">
                <button type="submit" className="btn" disabled={!readable}>
                  查找
                </button>
              </div>
            </form>

            {candidateSearch.active ? (
              <fieldset>
                <legend>相关文献查找结果</legend>
                {candidateRead.loading ? (
                  <p role="status">正在查找相关文献…</p>
                ) : candidateRead.error ? (
                  <p className="business-error" role="alert">
                    {candidateRead.error}
                  </p>
                ) : candidates.length ? (
                  <ul>
                    {candidates.map((candidate) => {
                      const self = candidate.id === source.id;
                      const title = candidate.metadata.title || '无题名文献';
                      return (
                        <li key={candidate.id}>
                          <label>
                            <input
                              type="checkbox"
                              checked={chosenIds.includes(candidate.id)}
                              disabled={!writable || self}
                              aria-label={`选择相关文献 ${title}`}
                              onChange={(event) =>
                                updateSelection(candidate.id, event.target.checked)
                              }
                            />
                            <span>{title}</span>
                            {self ? <span>当前文献</span> : null}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="empty-hint">没有匹配的相关文献。</p>
                )}
                <div className="ui-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={candidateSearch.offsets.length < 2}
                    onClick={() =>
                      setCandidateSearch((current) => ({
                        ...current,
                        offsets: current.offsets.slice(0, -1),
                      }))
                    }
                  >
                    上一页候选文献
                  </button>
                  <span>第 {candidateSearch.offsets.length} 页</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={candidateRead.value?.nextOffset === undefined}
                    onClick={() => {
                      const next = candidateRead.value?.nextOffset;
                      if (next === undefined) return;
                      setCandidateSearch((current) => ({
                        ...current,
                        offsets: [...current.offsets, next],
                      }));
                    }}
                  >
                    下一页候选文献
                  </button>
                </div>
              </fieldset>
            ) : null}
          </div>
        )}
      </details>
    </section>
  );
}
