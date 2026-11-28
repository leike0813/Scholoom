import type { KernelClient } from '@scholoom/client';
import type { LibraryNote } from '@scholoom/protocol';
import { useEffect, useRef, useState } from 'react';
import { draftKey, readDraft, writeDraft } from '../drafts';
import { TrashActions } from './TrashActions';
import { useLibraryRead as useRead } from '@scholoom/library-ui/workbench';

const PAGE = 25;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';

type CreateDraft = {
  noteId: string;
  libraryId: string;
  title: string;
  sourceId: string | null;
};

function readCreateDraft(key: string): CreateDraft | undefined {
  try {
    const value = JSON.parse(readDraft(key)) as Partial<CreateDraft> | null;
    if (
      value &&
      typeof value.noteId === 'string' &&
      typeof value.libraryId === 'string' &&
      typeof value.title === 'string' &&
      (value.sourceId === null || typeof value.sourceId === 'string')
    )
      return {
        noteId: value.noteId,
        libraryId: value.libraryId,
        title: value.title,
        sourceId: value.sourceId,
      };
  } catch {
    /* An unreadable creation draft remains available for inspection. */
  }
  return undefined;
}

export function ReadingSection({
  client,
  libraryId,
  sourceId,
  enabled,
  readable,
  writable,
  tick,
  onOpenNote,
}: {
  client: KernelClient;
  libraryId: string;
  sourceId: string | null;
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  tick: number;
  onOpenNote?: ((note: LibraryNote, libraryId: string) => void) | undefined;
}) {
  const scope = `${libraryId}:${sourceId ?? 'independent'}`;
  const createKey = draftKey(
    client.getSnapshot().status?.dataDirectory,
    'library-note-create',
    libraryId,
    sourceId ?? 'independent',
  );
  const liveKey = useRef(createKey);
  liveKey.current = createKey;

  const [paging, setPaging] = useState({ scope, offsets: [0] });
  const offsets = paging.scope === scope ? paging.offsets : [0];
  const offset = offsets.at(-1) ?? 0;
  const [reload, setReload] = useState(0);
  const listRead = useRead(
    `notes:${readable}:${scope}:${offset}`,
    readable
      ? () =>
          client.call('library.notes', {
            libraryId,
            sourceId,
            offset,
            limit: PAGE,
          })
      : undefined,
    tick + reload,
  );
  const notes = listRead.value?.notes ?? [];

  const [draft, setDraft] = useState<CreateDraft | undefined>(() => readCreateDraft(createKey));
  const [title, setTitle] = useState(() => readCreateDraft(createKey)?.title ?? '');
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const saved = readCreateDraft(createKey);
    setDraft(saved);
    setTitle(saved?.title ?? '');
    setBusy('');
    setActionError('');
    setNotice('');
  }, [createKey]);

  const settle = (note: LibraryNote, startedKey: string) => {
    writeDraft(startedKey, '');
    setReload((value) => value + 1);
    if (liveKey.current !== startedKey) return;
    setDraft(undefined);
    setTitle('');
    setNotice(`已创建笔记“${note.title}”。`);
    onOpenNote?.(note, libraryId);
  };

  const create = async (input: CreateDraft) => {
    const startedKey = createKey;
    setBusy('create');
    setActionError('');
    setNotice('');
    writeDraft(startedKey, JSON.stringify(input));
    setDraft(input);
    try {
      const result = await client.call('library.createNote', {
        libraryId: input.libraryId,
        noteId: input.noteId,
        title: input.title,
        content: '',
        ...(input.sourceId ? { sourceId: input.sourceId } : {}),
      });
      settle(result.note, startedKey);
    } catch (reason) {
      if (liveKey.current === startedKey) setActionError(messageOf(reason));
    } finally {
      if (liveKey.current === startedKey) setBusy('');
    }
  };

  const startCreate = () => {
    const clean = title.trim();
    if (!clean || draft || !readable || !writable || busy) return;
    void create({
      noteId: crypto.randomUUID(),
      libraryId,
      title: clean,
      sourceId,
    });
  };

  const check = async () => {
    if (!draft || busy) return;
    const startedKey = createKey;
    setBusy('check');
    setActionError('');
    try {
      const result = await client.call('library.note', {
        libraryId: draft.libraryId,
        noteId: draft.noteId,
      });
      settle(result.note, startedKey);
    } catch (reason) {
      if (liveKey.current === startedKey) setActionError(messageOf(reason));
    } finally {
      if (liveKey.current === startedKey) setBusy('');
    }
  };

  return (
    <section
      className="catalog-section"
      id={sourceId ? 'section-reading' : undefined}
      aria-label={sourceId ? '题录笔记' : '独立笔记'}
    >
      <div className="catalog-section-header">
        <span>{sourceId ? '笔记' : '独立笔记'}</span>
      </div>
      {actionError ? (
        <p className="business-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}

      {draft ? (
        <div>
          <p role="status">库笔记创建结果待核查。</p>
          <p>{draft.title}</p>
          <div className="file-view-controls">
            <button
              type="button"
              className="btn"
              aria-busy={busy === 'check'}
              disabled={!readable || !!busy}
              onClick={() => void check()}
            >
              核查笔记创建结果
            </button>
            <button
              type="button"
              className="btn"
              aria-busy={busy === 'create'}
              disabled={!readable || !writable || !!busy}
              onClick={() => void create(draft)}
            >
              按原输入重试创建
            </button>
          </div>
        </div>
      ) : (
        <div>
          <label>
            笔记标题
            <input
              aria-label="新笔记标题"
              maxLength={512}
              value={title}
              disabled={!enabled || !readable || !writable}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn"
            disabled={!readable || !writable || !!busy || !title.trim()}
            onClick={startCreate}
          >
            创建空笔记并打开
          </button>
          {enabled && readable && !writable ? (
            <p className="empty-hint">需先授权库写入才能创建笔记。</p>
          ) : null}
        </div>
      )}

      {listRead.error ? (
        <p className="business-error" role="alert">
          {listRead.error}
        </p>
      ) : null}
      {!readable ? <p className="empty-hint">需先授权库读取。</p> : null}
      {readable && !listRead.value ? <p className="empty-hint">正在读取笔记…</p> : null}
      {readable && listRead.value && !notes.length ? (
        <p className="empty-hint">该范围还没有笔记</p>
      ) : null}
      <ul>
        {notes.map((note) => (
          <li key={note.id}>
            <div>
              <span>{note.title}</span> · <span>{note.updatedAt}</span>
            </div>
            <div className="file-view-controls">
              {onOpenNote ? (
                <button
                  type="button"
                  className="btn"
                  aria-label={`打开笔记 ${note.title}`}
                  disabled={!enabled || !readable}
                  onClick={() => onOpenNote(note, libraryId)}
                >
                  打开
                </button>
              ) : null}
              <TrashActions
                key={`${note.id}:${note.revision}`}
                client={client}
                libraryId={libraryId}
                target={{ kind: 'note', id: note.id }}
                revision={note.revision}
                title={note.title}
                writable={enabled && readable && writable}
                onChanged={() => setReload((value) => value + 1)}
              />
            </div>
          </li>
        ))}
      </ul>
      <div className="file-view-controls">
        <button
          type="button"
          className="btn"
          disabled={!readable || offsets.length < 2}
          onClick={() => setPaging({ scope, offsets: offsets.slice(0, -1) })}
        >
          上一页笔记
        </button>
        <button
          type="button"
          className="btn"
          disabled={!readable || listRead.value?.nextOffset === undefined}
          onClick={() => {
            const next = listRead.value?.nextOffset;
            if (next !== undefined) setPaging({ scope, offsets: [...offsets, next] });
          }}
        >
          下一页笔记
        </button>
      </div>
    </section>
  );
}
