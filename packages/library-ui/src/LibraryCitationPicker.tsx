import { OperationError } from '@scholoom/protocol/core';
import type { LibraryInputs, LibraryOutputs, LibrarySource } from '@scholoom/protocol/library';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { CatalogLookup } from './CatalogLookup.js';
import { useCatalogNavigation, useCatalogPage } from './catalog-page.js';
import { createLibraryDrafts, draftKey } from './drafts.js';
import { useLibraryStatus } from './library-status.js';
import type { LibraryChannel, LibraryReads } from './ports.js';

export interface LibraryCitationChannel {
  readonly reads: Pick<LibraryReads, 'library.status' | 'library.list'> & {
    'library.record'(
      input: LibraryInputs['library.record'],
    ): Promise<LibraryOutputs['library.record']>;
  };
  subscribe: LibraryChannel['subscribe'];
}

export function LibraryCitationPicker({
  channel,
  onChoose,
  onCancel,
  theme,
}: {
  channel: LibraryCitationChannel;
  onChoose(key: string): void;
  onCancel(): void;
  theme?: 'light' | 'dark';
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [drafts] = useState(() => createLibraryDrafts());
  const { status, revision } = useLibraryStatus(channel, true);
  const library = status.value;
  const navigation = useCatalogNavigation('citation', drafts);
  const { query, activeQuery, offset, offsets, setOffsets, setQuery } = navigation;
  const range = draftKey(library?.id ?? '', activeQuery, String(offset));
  const page = useCatalogPage({
    reads: channel.reads,
    rangeKey: range,
    readable: library?.read === true,
    offset,
    query: activeQuery,
    revision,
  });
  const entries = library?.read && query.trim() === activeQuery ? page.value?.sources : undefined;
  const [selection, setSelection] = useState<{
    channel: LibraryCitationChannel;
    range: string;
    entry: LibrarySource;
  }>();
  const selected =
    selection?.channel === channel && selection.range === range ? selection.entry : undefined;
  const selectedIndex = entries?.findIndex((entry) => entry.id === selected?.id) ?? -1;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<symbol | undefined>(undefined);
  const bound = useRef({ channel, libraryId: library?.id, onChoose });
  const latest = useRef({ channel, libraryId: library?.id, range, query, onChoose });
  latest.current = { channel, libraryId: library?.id, range, query, onChoose };

  useLayoutEffect(() => {
    const view = dialog.current;
    view?.showModal();
    if (search.current?.disabled) cancel.current?.focus();
    else search.current?.focus();
    return () => {
      request.current = undefined;
      view?.close();
    };
  }, []);

  useLayoutEffect(() => {
    const previous = bound.current;
    const switchedLibrary =
      previous.channel !== channel ||
      (previous.libraryId && library?.id && previous.libraryId !== library.id);
    if (switchedLibrary || previous.onChoose !== onChoose) {
      request.current = undefined;
      setBusy(false);
      setSelection(undefined);
      setError(switchedLibrary ? '文献库已切换，请重新选择。' : '');
    }
    bound.current = { channel, libraryId: library?.id, onChoose };
  }, [channel, library?.id, onChoose]);

  const choose = async (entry: LibrarySource) => {
    if (!library?.read || request.current || !entries?.some((source) => source.id === entry.id))
      return;
    const { reads } = channel;
    const libraryId = library.id;
    const scope = latest.current;
    const token = Symbol();
    request.current = token;
    setBusy(true);
    setError('');
    const current = () =>
      request.current === token &&
      latest.current.channel === scope.channel &&
      latest.current.range === scope.range &&
      latest.current.query === scope.query &&
      latest.current.onChoose === scope.onChoose &&
      latest.current.libraryId === libraryId;
    const check = async () => {
      const state = await reads['library.status']({});
      if (state.id !== libraryId)
        throw new OperationError('instanceMismatch', '文献库已切换，请重新选择。');
      if (!state.read) throw new OperationError('permissionDenied', '文献库读取未授权。');
      return state.revision;
    };
    try {
      const before = await check();
      if (!current()) return;
      const read = () => reads['library.record']({ libraryId, sourceId: entry.id, limit: 1 });
      let found = await read();
      const after = await check();
      if (!current()) return;
      if (before !== after) {
        found = await read();
        const finalRevision = await check();
        if (!current()) return;
        if (after !== finalRevision)
          throw new OperationError('contentChanged', '题录已变化，请重新选择。');
      }
      if (found.sourceId !== entry.id || found.revision !== entry.revision)
        throw new OperationError('contentChanged', '题录已变化，请重新选择。');
      if (!found.citationKey)
        throw new OperationError('notFound', '此题录没有正式引用键，请在文献库中设置。');
      scope.onChoose(found.citationKey.value);
    } catch (reason) {
      if (current()) setError(reason instanceof Error ? reason.message : '无法核对正式引用键。');
    } finally {
      if (request.current === token) {
        request.current = undefined;
        setBusy(false);
      }
    }
  };
  const changePage = (next: number[]) => {
    setOffsets(next);
    setSelection(undefined);
    setError('');
  };
  const stop = () => {
    request.current = undefined;
    setBusy(false);
    onCancel();
  };
  const message = error || status.error || page.error;
  return (
    <dialog
      ref={dialog}
      className="scholoom-library-ui library-citation-picker"
      data-theme={theme}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        stop();
      }}
    >
      <h2 id={title}>从文献库插入引文</h2>
      <CatalogLookup
        searchRef={search}
        query={query}
        readable={library?.read !== false && !busy}
        currentPage={offsets.length}
        hasNext={!!entries && page.value?.nextOffset !== undefined}
        onQueryChange={(value) => {
          setQuery(value);
          changePage([0]);
        }}
        onPrevious={() => changePage(offsets.slice(0, -1))}
        onNext={() => {
          const next = page.value?.nextOffset;
          if (next !== undefined) changePage([...offsets, next]);
        }}
      />
      {message ? <p role="alert">{message}</p> : null}
      {library?.read === false ? (
        <p role="status">文献库读取未授权。</p>
      ) : !entries ? (
        <p role="status">正在读取题录…</p>
      ) : entries.length ? (
        <div role="listbox" aria-label="选择题录" className="library-citation-options">
          {entries.map((entry, index) => (
            <button
              key={entry.id}
              className="btn"
              type="button"
              role="option"
              aria-selected={selected?.id === entry.id}
              tabIndex={index === Math.max(0, selectedIndex) ? 0 : -1}
              disabled={busy}
              onClick={() => {
                setError('');
                setSelection({ channel, range, entry });
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void choose(entry);
                } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const step = event.key === 'ArrowDown' ? 1 : -1;
                  const neighbor = entries[index + step];
                  const button =
                    step === 1
                      ? event.currentTarget.nextElementSibling
                      : event.currentTarget.previousElementSibling;
                  if (neighbor && button instanceof HTMLButtonElement) {
                    setSelection({ channel, range, entry: neighbor });
                    button.focus();
                  }
                }
              }}
            >
              {entry.metadata.title || '未命名题录'}
            </button>
          ))}
        </div>
      ) : (
        <p role="status">没有匹配的题录。</p>
      )}
      <div className="file-view-controls">
        <button ref={cancel} type="button" className="btn" onClick={stop}>
          取消
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={selectedIndex < 0 || busy}
          onClick={() => selected && void choose(selected)}
        >
          插入引文
        </button>
      </div>
    </dialog>
  );
}
