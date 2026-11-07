/**
 * 已有集合的名称及父关系更正。
 * 草稿按配置／工作台实例／库／集合保存，结果未知时只核查原请求。
 */
import { type KernelClient, KernelClientError } from '@scholoom/client';
import type { CollectionEditReceipt, LibraryCollection } from '@scholoom/protocol';
import { useEffect, useRef, useState } from 'react';
import { workbenchInstanceId } from '../context-drafts';
import { draftKey, readDraft, subscribeDraft, writeDraft } from '../drafts';
import { ConfirmAction } from '../shell/menu';
import { useLibraryRead } from './useLibraryRead';

const PAGE = 25;
const NAME_LIMIT = 200;

type Changes = { name?: string; parentId?: string | null };
type TargetPath = { id: string; name: string };
type Pending = {
  requestId: string;
  expectedRevision: number;
  changes: Changes;
  generation: number;
  targetTitle: string;
  targetPath: TargetPath[];
};
type Draft = {
  libraryId: string;
  collectionId: string;
  generation: number;
  expectedRevision: number;
  baseName: string;
  baseParentId: string | null;
  name: string;
  parentTitle: string;
  targetId: string | null;
  targetTitle: string;
  targetPath: TargetPath[];
  pending?: Pending | undefined;
  error?: string | undefined;
  notice?: string | undefined;
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';
const parentIdOf = (collection: Pick<LibraryCollection, 'parentId'>) => collection.parentId ?? null;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isPath = (value: unknown): value is TargetPath[] =>
  Array.isArray(value) &&
  value.every(
    (item) => isRecord(item) && typeof item.id === 'string' && typeof item.name === 'string',
  );
const isChanges = (value: unknown): value is Changes =>
  isRecord(value) &&
  Object.keys(value).length > 0 &&
  Object.keys(value).every((key) => key === 'name' || key === 'parentId') &&
  (value.name === undefined || typeof value.name === 'string') &&
  (value.parentId === undefined || value.parentId === null || typeof value.parentId === 'string');
const isPending = (value: unknown): value is Pending =>
  isRecord(value) &&
  typeof value.requestId === 'string' &&
  Number.isSafeInteger(value.expectedRevision) &&
  Number(value.expectedRevision) > 0 &&
  isChanges(value.changes) &&
  Number.isSafeInteger(value.generation) &&
  typeof value.targetTitle === 'string' &&
  isPath(value.targetPath);

/** 只读取属于当前库与集合的草稿；损坏内容不参与编辑。 */
const readStored = (key: string, libraryId: string, collectionId: string): Draft | undefined => {
  try {
    const value: unknown = JSON.parse(readDraft(key) || 'null');
    if (
      isRecord(value) &&
      value.libraryId === libraryId &&
      value.collectionId === collectionId &&
      Number.isSafeInteger(value.generation) &&
      Number(value.generation) >= 0 &&
      Number.isSafeInteger(value.expectedRevision) &&
      Number(value.expectedRevision) > 0 &&
      typeof value.baseName === 'string' &&
      (value.baseParentId === null || typeof value.baseParentId === 'string') &&
      typeof value.name === 'string' &&
      typeof value.parentTitle === 'string' &&
      (value.targetId === null || typeof value.targetId === 'string') &&
      typeof value.targetTitle === 'string' &&
      isPath(value.targetPath) &&
      (value.pending === undefined || isPending(value.pending)) &&
      (value.error === undefined || typeof value.error === 'string') &&
      (value.notice === undefined || typeof value.notice === 'string')
    )
      return value as unknown as Draft;
  } catch {
    /* 损坏的草稿保留在原存储中，等待人工核查。 */
  }
  return undefined;
};

const freshDraft = (
  libraryId: string,
  collection: LibraryCollection,
  parentTitle: string,
  generation = 0,
): Draft => {
  const parentId = parentIdOf(collection);
  return {
    libraryId,
    collectionId: collection.id,
    generation,
    expectedRevision: collection.revision,
    baseName: collection.name,
    baseParentId: parentId,
    name: collection.name,
    parentTitle,
    targetId: parentId,
    targetTitle: parentId ? parentTitle : '根集合',
    targetPath: [],
  };
};

async function readCurrent(client: KernelClient, libraryId: string, collectionId: string) {
  const collection = await client.call('library.collection', { libraryId, collectionId });
  let parentTitle = '';
  if (collection.parentId) {
    try {
      const parent = await client.call('library.collection', {
        libraryId,
        collectionId: collection.parentId,
      });
      parentTitle = parent.name;
    } catch {
      /* 父项题名未读取时仍可保留当前关系；不把未知父项改为根。 */
    }
  }
  return { collection, parentTitle };
}

export function CollectionDetailsEditor({
  client,
  libraryId,
  collectionId,
  collectionName,
  enabled,
  readable,
  writable,
  onChanged,
  onClose,
}: {
  client: KernelClient;
  libraryId: string;
  collectionId: string;
  collectionName: string;
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  onChanged: (collectionId: string, name?: string) => void;
  onClose: () => void;
}) {
  const directory = client.getSnapshot().status?.dataDirectory ?? '';
  const canRead = enabled && readable;
  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [confirmReload, setConfirmReload] = useState(false);
  const [browsePath, setBrowsePath] = useState<TargetPath[]>([]);
  const [browseOffset, setBrowseOffset] = useState(0);
  const [browseRefresh, setBrowseRefresh] = useState(0);

  const mounted = useRef(false);
  const keyRef = useRef('');
  const draftRef = useRef<Draft | undefined>(undefined);
  const nameRef = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const browseRevision = useRef<number | undefined>(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const applyAt = (key: string, next: Draft | undefined, persist = true) => {
    if (keyRef.current === key) {
      draftRef.current = next;
      if (mounted.current) setDraft(next);
    }
    return persist ? writeDraft(key, next ? JSON.stringify(next) : '') : true;
  };
  const liveAt = (key: string) =>
    keyRef.current === key && mounted.current
      ? draftRef.current
      : readStored(key, libraryId, collectionId);

  useEffect(() => {
    if (!libraryId) return;
    const key = draftKey(
      directory,
      workbenchInstanceId(),
      'library',
      libraryId,
      'collection',
      collectionId,
    );
    keyRef.current = key;
    draftRef.current = undefined;
    setDraft(undefined);
    setLoadError('');
    let active = true;
    const unsubscribe = subscribeDraft(key, () => {
      const latest = readStored(key, libraryId, collectionId);
      if (latest && active) {
        draftRef.current = latest;
        setDraft(latest);
      }
    });
    const stored = readStored(key, libraryId, collectionId);
    if (stored) {
      draftRef.current = stored;
      setDraft(stored);
    }
    if (!canRead) {
      setLoading(false);
      if (!stored) setLoadError('需先授权库读取才能编辑集合信息。');
      return () => {
        active = false;
        unsubscribe();
      };
    }
    setLoading(!stored);
    void readCurrent(client, libraryId, collectionId).then(
      ({ collection, parentTitle }) => {
        if (!active) return;
        const latest = draftRef.current;
        if (!latest) {
          const fresh = freshDraft(libraryId, collection, parentTitle);
          draftRef.current = fresh;
          setDraft(fresh);
        } else {
          const actualParentId = parentIdOf(collection);
          const followsBase = latest.targetId === latest.baseParentId;
          const next: Draft = {
            ...latest,
            parentTitle: actualParentId === latest.baseParentId ? parentTitle : latest.parentTitle,
          };
          if (followsBase) next.targetTitle = actualParentId ? parentTitle : '根集合';
          draftRef.current = next;
          setDraft(next);
          if (stored) writeDraft(key, JSON.stringify(next));
        }
        setLoading(false);
      },
      (reason) => {
        if (!active) return;
        setLoadError(`读取集合失败：${messageOf(reason)}`);
        setLoading(false);
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [canRead, client, collectionId, directory, libraryId]);

  useEffect(() => {
    if (!draft || focused.current) return;
    focused.current = true;
    const frame = requestAnimationFrame(() => nameRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [draft]);

  const update = (
    patch: Partial<Pick<Draft, 'name' | 'targetId' | 'targetTitle' | 'targetPath'>>,
  ) => {
    const key = keyRef.current;
    const current = liveAt(key);
    if (!current) return;
    applyAt(key, {
      ...current,
      ...patch,
      generation: current.generation + 1,
      error: undefined,
      notice: undefined,
    });
  };

  const browseParentId = browsePath.at(-1)?.id ?? null;
  const browsePlace = browsePath.at(-1)?.name ?? '根集合';
  const browseRead = useLibraryRead(
    [
      'collection-targets',
      libraryId,
      browseParentId ?? 'root',
      String(browseOffset),
      String(canRead),
      String(browseRefresh),
    ].join(':'),
    canRead
      ? () =>
          client.call('library.collections', {
            libraryId,
            parentId: browseParentId,
            offset: browseOffset,
            limit: PAGE,
            ...(browseOffset > 0 && browseRevision.current !== undefined
              ? { observedLibraryRevision: browseRevision.current }
              : {}),
          })
      : undefined,
  );
  if (browseRead.value?.libraryRevision !== undefined)
    browseRevision.current = browseRead.value.libraryRevision;

  const dirty =
    !!draft && (draft.name.trim() !== draft.baseName || draft.targetId !== draft.baseParentId);
  const targetLabel = draft
    ? draft.targetId === null
      ? '根集合'
      : draft.targetTitle || draft.parentTitle || '所选父集合（题名未读取）'
    : '';
  const currentParent =
    draft?.baseParentId === null ? '根集合' : draft?.parentTitle || '当前父集合（题名未读取）';

  const settle = (key: string, receipt: CollectionEditReceipt, request: Pending) => {
    const current = liveAt(key);
    if (!current || current.pending?.requestId !== request.requestId) return;
    if (
      receipt.requestId !== request.requestId ||
      receipt.libraryId !== libraryId ||
      receipt.collectionId !== collectionId
    ) {
      applyAt(key, {
        ...current,
        error: '核查结果与原集合请求不一致；保留原保存，请继续核查。',
      });
      return;
    }
    if (receipt.state === 'rejected') {
      applyAt(key, {
        ...current,
        pending: undefined,
        error: receipt.error.message,
        notice: undefined,
      });
      return;
    }

    const moved = Object.hasOwn(request.changes, 'parentId');
    const renamed = request.changes.name !== undefined;
    const notice =
      receipt.status === 'unchanged'
        ? '集合信息与库中一致，未作改动。'
        : moved && renamed
          ? '集合名称和父级已保存。'
          : moved
            ? '集合已移动。'
            : '集合名称已保存。';
    const nextParentTitle = receipt.after.parentId
      ? moved
        ? request.targetTitle
        : current.parentTitle
      : '';
    if (current.generation === request.generation) {
      const next = {
        ...freshDraft(libraryId, receipt.after, nextParentTitle, current.generation),
        notice,
      };
      // 先广播完整结算态，保证新挂实例不会只看到随后清空的存储。
      applyAt(key, next);
      writeDraft(key, '');
    } else {
      applyAt(key, {
        ...current,
        expectedRevision: receipt.after.revision,
        baseName: receipt.after.name,
        baseParentId: parentIdOf(receipt.after),
        parentTitle: nextParentTitle,
        pending: undefined,
        error: undefined,
        notice: `${notice} 之后的编辑尚未保存。`,
      });
    }
    if (mounted.current && keyRef.current === key) {
      browseRevision.current = undefined;
      setBrowseRefresh((value) => value + 1);
    }
    onChanged(receipt.collectionId, receipt.after.name);
  };

  const save = async () => {
    const key = keyRef.current;
    const current = liveAt(key);
    if (!current || busy || loading || current.pending || !enabled || !readable || !writable)
      return;
    const name = current.name.trim();
    if (!name) {
      applyAt(key, { ...current, error: '集合名称不能为空。' });
      return;
    }
    if (name.length > NAME_LIMIT) {
      applyAt(key, { ...current, error: `集合名称不超过 ${NAME_LIMIT} 字符。` });
      return;
    }
    const changes: Changes = {};
    if (name !== current.baseName) changes.name = name;
    if (current.targetId !== current.baseParentId) changes.parentId = current.targetId;
    if (!Object.keys(changes).length) {
      applyAt(key, { ...current, error: '集合名称和父级均未更改。' });
      return;
    }
    const request: Pending = {
      requestId: crypto.randomUUID(),
      expectedRevision: current.expectedRevision,
      changes,
      generation: current.generation,
      targetTitle: current.targetId === null ? '根集合' : current.targetTitle,
      targetPath: current.targetPath.map((entry) => ({ ...entry })),
    };
    if (
      !applyAt(key, {
        ...current,
        pending: request,
        error: undefined,
        notice: undefined,
      })
    ) {
      applyAt(key, {
        ...current,
        error: '无法持久保存草稿，本次保存尚未发送。',
      });
      return;
    }
    setBusy(true);
    try {
      const receipt = await client.call('library.editCollection', {
        libraryId,
        requestId: request.requestId,
        collectionId,
        expectedRevision: request.expectedRevision,
        changes: request.changes,
      });
      settle(key, receipt, request);
    } catch (reason) {
      const latest = liveAt(key);
      if (!latest || latest.pending?.requestId !== request.requestId) return;
      if (
        !(reason instanceof KernelClientError) ||
        ['outcomeUnknown', 'protocolIncompatible'].includes(reason.code)
      ) {
        applyAt(key, {
          ...latest,
          error: '保存结果未明，原请求已保留，请核查保存结果。',
        });
      } else {
        applyAt(key, {
          ...latest,
          pending: undefined,
          error: messageOf(reason),
        });
      }
    } finally {
      if (mounted.current && keyRef.current === key) setBusy(false);
    }
  };

  const check = async () => {
    const key = keyRef.current;
    const current = liveAt(key);
    const pending = current?.pending;
    if (!pending || !key || checking || !enabled || !readable) return;
    setChecking(true);
    try {
      const result = await client.call('library.collectionEditResult', {
        libraryId,
        requestId: pending.requestId,
      });
      const latest = liveAt(key);
      if (!latest || latest.pending?.requestId !== pending.requestId) return;
      if (result.libraryId !== libraryId || result.outcome.requestId !== pending.requestId) {
        applyAt(key, {
          ...latest,
          error: '核查结果与原请求不一致；保留原保存，请继续核查。',
        });
      } else if (result.outcome.state === 'notFound') {
        applyAt(key, {
          ...latest,
          error: '尚未查到原请求结果；保留原保存，请继续核查。',
        });
      } else {
        settle(key, result.outcome, pending);
      }
    } catch (reason) {
      const latest = liveAt(key);
      if (latest?.pending?.requestId === pending.requestId)
        applyAt(key, {
          ...latest,
          error: `核查未完成：${messageOf(reason)}`,
        });
    } finally {
      if (mounted.current && keyRef.current === key) setChecking(false);
    }
  };

  const reload = async (force = false): Promise<boolean> => {
    const key = keyRef.current;
    const current = liveAt(key);
    if (!key || !enabled || !readable || loading || current?.pending) return false;
    if (dirty && !force) {
      setConfirmReload(true);
      return false;
    }
    const startedGeneration = current?.generation;
    setLoading(true);
    setLoadError('');
    try {
      const { collection, parentTitle } = await readCurrent(client, libraryId, collectionId);
      const latest = liveAt(key);
      if (latest?.pending || latest?.generation !== startedGeneration) {
        if (mounted.current) setLoadError('集合在重新读取期间有了新的编辑；保留当前草稿。');
        return false;
      }
      const next = {
        ...freshDraft(libraryId, collection, parentTitle),
        notice: '已按库中当前信息重新读取。',
      };
      applyAt(key, next, false);
      writeDraft(key, '');
      if (mounted.current) {
        setConfirmReload(false);
        setLoadError('');
      }
      return true;
    } catch (reason) {
      if (mounted.current) setLoadError(`重新读取失败：${messageOf(reason)}`);
      return false;
    } finally {
      if (mounted.current && keyRef.current === key) setLoading(false);
    }
  };

  const candidates = (browseRead.value?.collections ?? []).filter(
    (collection) => collection.id !== collectionId,
  );
  const selectedPath = draft?.targetPath.length
    ? ['根集合', ...draft.targetPath.map((entry) => entry.name)].join(' / ')
    : '';
  const summary = draft ? `将保存：名称《${draft.name.trim()}》 · 父项《${targetLabel}》` : '';
  const displayedError = draft?.error || loadError;

  return (
    <section aria-label="集合编辑" className="collection-details-editor">
      <fieldset className="ui-form">
        <legend>编辑集合《{draft?.baseName || collectionName}》</legend>
        <label>
          集合名称
          <input
            ref={nameRef}
            aria-label="集合名称"
            disabled={!draft || loading}
            maxLength={NAME_LIMIT}
            value={draft?.name ?? ''}
            onChange={(event) => update({ name: event.target.value })}
          />
        </label>
        <p className="empty-hint">当前父级：{currentParent || '正在读取…'}</p>
        <p className="empty-hint">
          目标父级：{draft ? targetLabel : '正在读取…'}
          {selectedPath ? `（${selectedPath}）` : ''}
        </p>

        <fieldset>
          <legend>选择目标父级</legend>
          <p className="empty-hint">当前浏览：{browsePlace}</p>
          <div className="file-view-controls">
            <button
              type="button"
              className="btn btn-sm"
              aria-current={browsePath.length ? undefined : 'location'}
              onClick={() => {
                setBrowsePath([]);
                setBrowseOffset(0);
              }}
            >
              根集合
            </button>
            {browsePath.map((entry, index) => (
              <button
                key={entry.id}
                type="button"
                className="btn btn-sm"
                aria-current={index === browsePath.length - 1 ? 'location' : undefined}
                onClick={() => {
                  setBrowsePath(browsePath.slice(0, index + 1));
                  setBrowseOffset(0);
                }}
              >
                {entry.name}
              </button>
            ))}
          </div>
          <div className="file-view-controls">
            <button
              type="button"
              className="btn"
              aria-pressed={draft?.targetId === null}
              onClick={() => update({ targetId: null, targetTitle: '根集合', targetPath: [] })}
            >
              选择根集合
            </button>
            {browsePath.length ? (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setBrowsePath((path) => path.slice(0, -1));
                  setBrowseOffset(0);
                }}
              >
                返回上一级
              </button>
            ) : null}
          </div>
          {!canRead ? (
            <p className="empty-hint">需先授权库读取才能浏览目标父级。</p>
          ) : browseRead.error ? (
            <p className="business-error" role="alert">
              {browseRead.error}
            </p>
          ) : !browseRead.value ? (
            <p role="status">正在读取当前层集合…</p>
          ) : !candidates.length ? (
            <p className="empty-hint">当前层没有其他可选的集合。</p>
          ) : (
            <ul className="collection-navigation-list" aria-label="可选目标父集合">
              {candidates.map((collection) => {
                const targetPath = [...browsePath, { id: collection.id, name: collection.name }];
                const selected =
                  draft?.targetId === collection.id &&
                  draft.targetPath.map((entry) => entry.id).join('\n') ===
                    targetPath.map((entry) => entry.id).join('\n');
                return (
                  <li key={collection.id} className="collection-navigation-row">
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`选择目标父集合 ${collection.name}`}
                      aria-pressed={selected}
                      onClick={() =>
                        update({
                          targetId: collection.id,
                          targetTitle: collection.name,
                          targetPath,
                        })
                      }
                    >
                      {collection.name}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`浏览集合 ${collection.name} 的子集合`}
                      onClick={() => {
                        setBrowsePath(targetPath);
                        setBrowseOffset(0);
                      }}
                    >
                      子集合
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {browseRead.value ? (
            <div className="file-view-controls">
              {browseOffset > 0 ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label="上一页父级候选"
                  onClick={() => setBrowseOffset(Math.max(0, browseOffset - PAGE))}
                >
                  上一页
                </button>
              ) : null}
              {browseRead.value.nextOffset !== undefined ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label="下一页父级候选"
                  onClick={() => setBrowseOffset(browseRead.value?.nextOffset ?? browseOffset)}
                >
                  下一页
                </button>
              ) : null}
            </div>
          ) : null}
        </fieldset>

        <p className="empty-hint">{summary}</p>
        {draft?.pending ? (
          <p role="status">保存结果未明，原请求已保留；可继续编辑，重新保存前需先核查。</p>
        ) : null}
        {displayedError ? (
          <p className="business-error" role="alert">
            {displayedError}
          </p>
        ) : null}
        {draft?.notice ? (
          <p role="status" aria-label="集合信息保存结果">
            {draft.notice}
          </p>
        ) : null}
        <div className="file-view-controls">
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              !draft ||
              !enabled ||
              !readable ||
              !writable ||
              busy ||
              loading ||
              !!draft.pending ||
              !dirty
            }
            aria-busy={busy || undefined}
            onClick={() => void save()}
          >
            保存集合信息
          </button>
          {draft?.pending ? (
            <button
              type="button"
              className="btn"
              disabled={!enabled || !readable || checking}
              aria-busy={checking || undefined}
              onClick={() => void check()}
            >
              核查保存
            </button>
          ) : null}
          <button
            type="button"
            className="btn"
            disabled={!enabled || !readable || loading || !!draft?.pending}
            onClick={() => void reload()}
          >
            重新读取集合
          </button>
          <button type="button" className="btn" onClick={onClose}>
            关闭编辑器
          </button>
        </div>
        {!writable ? <p className="empty-hint">需先授权库写入才能保存集合信息。</p> : null}
        {confirmReload ? (
          <ConfirmAction
            description="重新读取会用库中当前的名称和父级替换这份草稿。"
            confirmLabel="丢弃草稿并重新读取"
            cancelLabel="保留草稿"
            busy={loading}
            onCancel={() => setConfirmReload(false)}
            onConfirm={() => reload(true)}
          />
        ) : null}
      </fieldset>
    </section>
  );
}
