import { type KernelClient, KernelClientError } from '@scholoom/client';
import type { LibrarySource, OrganizationOutputs, OrganizationReceipt } from '@scholoom/protocol';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { draftKey, readDraft, subscribeDraft, writeDraft } from '../drafts';
import { Dialog } from '../shell/dialog';
import { IconLayers } from '../shell/icons';
import { ConfirmAction } from '../shell/menu';
import { CollectionBrowser } from './CollectionBrowser';
import {
  emptyOrganizationIntent,
  type OrganizationDraft,
  type OrganizationIntent,
  type OrganizationItem,
  type OrganizationPending,
  planOrganization,
  restoreOrganization,
  settleOrganization,
} from './library-organization';

const PAGE = 25;
const messageOf = (reason: unknown) => (reason instanceof Error ? reason.message : '操作未完成。');
const labels = { applied: '已更正', unchanged: '未变', blocked: '阻塞', notApplied: '整组未应用' };
type Edit = OrganizationOutputs['library.organizationEdit'];

export function LibraryOrganizationActions({
  client,
  scope,
  libraryId,
  selection,
  sources,
  enabled,
  readable,
  writable,
  onChanged,
}: {
  client: KernelClient;
  scope: string;
  libraryId: string;
  selection: readonly { sourceId: string; observedRevision: number }[];
  sources: readonly LibrarySource[];
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  onChanged: () => void;
}) {
  const key = draftKey(scope, 'organization');
  const [draft, setDraft] = useState<OrganizationDraft>();
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [corrupt, setCorrupt] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [previewOffset, setPreviewOffset] = useState(0);
  const [edit, setEdit] = useState<Edit>();
  const [editOffset, setEditOffset] = useState(0);
  const [editError, setEditError] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const mounted = useRef(true);
  const reading = useRef(0);
  const detailReading = useRef(0);
  const lock = useRef(false);
  const access = useRef({ enabled, readable, writable });
  access.current = { enabled, readable, writable };
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    mounted.current = true;
    const sync = () => {
      try {
        const current = restoreOrganization(readDraft(key), libraryId);
        setDraft(current);
        setCorrupt(false);
      } catch (reason) {
        setDraft(undefined);
        setCorrupt(true);
        setError(messageOf(reason));
      }
    };
    sync();
    const unsubscribe = subscribeDraft(key, sync);
    return () => {
      mounted.current = false;
      reading.current++;
      detailReading.current++;
      unsubscribe();
    };
  }, [key, libraryId]);

  useEffect(() => {
    if (!enabled || !readable) {
      reading.current++;
      detailReading.current++;
      setEdit(undefined);
      setNames({});
    }
  }, [enabled, readable]);
  const current = () => restoreOrganization(readDraft(key), libraryId);
  const save = (value: OrganizationDraft) => writeDraft(key, JSON.stringify(value));
  const entry = draft?.entry ?? { field: 'tags', direction: 'add', text: '' };
  const field = entry.field,
    direction = entry.direction,
    tag = entry.text;
  const updateEntry = (patch: Partial<typeof entry>) => {
    const latest = current();
    if (latest && !latest.pending && !latest.receipt)
      save({ ...latest, entry: { ...entry, ...patch } });
  };
  const setTag = (text: string) => updateEntry({ text });
  const fail = (reason: unknown) => {
    if (mounted.current) setError(messageOf(reason));
  };

  const readItems = async (
    items: OrganizationItem[],
    refresh: boolean,
  ): Promise<OrganizationItem[]> => {
    const observed = refresh
      ? await Promise.all(
          items.map(async (item) => {
            const source = await client.call('library.get', { sourceId: item.sourceId });
            return { ...item, observedRevision: source.revision };
          }),
        )
      : items;
    if ((await client.call('library.status', {})).id !== libraryId)
      throw new Error('文献库已变化，请核对当前连接。');
    const loaded = await Promise.all(
      observed.map(async (item) => {
        const source = await client.call('library.get', { sourceId: item.sourceId });
        if (source.id !== item.sourceId || source.revision !== item.observedRevision)
          throw new Error('所选文献在读取期间已变化，请重新读取后预览。');
        return {
          ...item,
          title: source.metadata.title || item.title,
          tags: source.tags,
          collectionIds: source.collectionIds,
        };
      }),
    );
    if ((await client.call('library.status', {})).id !== libraryId)
      throw new Error('文献库在读取期间已变化，请核对当前连接。');
    return loaded;
  };

  const prepare = async (replace: boolean, refresh = false) => {
    if (lock.current || !enabled || !readable || corrupt) return;
    const old = current();
    if (old?.pending || (replace && !selection.length) || (!replace && !old)) return;
    const next: OrganizationDraft = replace
      ? {
          libraryId,
          generation: crypto.randomUUID(),
          items: selection.map((item) => ({
            ...item,
            title:
              sources.find((source) => source.id === item.sourceId)?.metadata.title ||
              '文献题名未读取',
          })),
          intent: emptyOrganizationIntent(),
          names: {},
        }
      : {
          ...(old as OrganizationDraft),
          generation: crypto.randomUUID(),
          preview: undefined,
          receipt: undefined,
          actionReceipt: undefined,
        };
    if (!next.items.length) return;
    save(next);
    setEdit(undefined);
    setEditError('');
    setError('');
    setPreviewOffset(0);
    const token = ++reading.current;
    lock.current = true;
    setBusy(true);
    try {
      const items = await readItems(next.items, refresh);
      const latest = current();
      if (
        token !== reading.current ||
        latest?.generation !== next.generation ||
        !access.current.readable ||
        !access.current.enabled
      )
        return;
      save({ ...latest, items });
    } catch (reason) {
      if (token === reading.current) fail(reason);
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const updateIntent = (intent: OrganizationIntent, targetNames = draft?.names ?? {}) => {
    const latest = current();
    if (!latest || latest.pending || latest.receipt || lock.current) return;
    save({
      ...latest,
      intent,
      names: targetNames,
      generation: crypto.randomUUID(),
      preview: undefined,
    });
    setError('');
    setPreviewOffset(0);
  };
  const addValue = (value: string, title?: string) => {
    if (!draft) return;
    if (field === 'tags' && (!value.trim() || value.length > 100)) {
      setError('标签需要包含文字且不超过100字符。');
      return;
    }
    const values = draft.intent[field][direction];
    updateIntent(
      {
        ...draft.intent,
        [field]: { ...draft.intent[field], [direction]: [...new Set([...values, value])] },
      },
      title ? { ...draft.names, [value]: title } : draft.names,
    );
    if (field === 'tags') setTag('');
  };
  const preview = () => {
    const latest = current();
    if (!latest || latest.pending || latest.receipt || lock.current) return;
    try {
      const plan = planOrganization(libraryId, latest.generation, latest.items, latest.intent);
      save({ ...latest, preview: plan.changes });
      setPreviewOffset(0);
      setError('');
    } catch (reason) {
      fail(reason);
    }
  };

  const finish = (
    request: OrganizationPending,
    generation: string,
    receipt: OrganizationReceipt,
  ) => {
    const latest = current();
    if (
      !latest ||
      latest.generation !== generation ||
      latest.pending?.input.requestId !== request.input.requestId
    )
      return;
    if (receipt.libraryId !== libraryId) {
      save({ ...latest, auditReceipt: receipt });
      fail(new Error('此结果来自原库，仅供审计；当前库不能认领原操作。'));
      return;
    }
    save(settleOrganization(latest, request, receipt));
    if (mounted.current) {
      setError('');
      setEdit(undefined);
      setEditError('');
    }
    if (receipt.state === 'committed') onChanged();
  };
  const send = async (request: OrganizationPending) => {
    const latest = current();
    if (!latest || latest.pending || lock.current || !enabled || !readable || !writable) return;
    if (!save({ ...latest, pending: request })) {
      save(latest);
      setError('无法保存本地整理记录，本次操作尚未发送。');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const receipt =
        request.method === 'library.organize'
          ? await client.call(request.method, request.input)
          : await client.call(request.method, request.input);
      finish(request, latest.generation, receipt);
    } catch (reason) {
      const now = current();
      if (
        now?.generation !== latest.generation ||
        now.pending?.input.requestId !== request.input.requestId
      )
        return;
      if (
        reason instanceof KernelClientError &&
        [
          'invalidRequest',
          'permissionDenied',
          'instanceMismatch',
          'contentChanged',
          'resourceLimit',
          'objectDeleted',
          'notFound',
        ].includes(reason.code)
      ) {
        save({ ...now, pending: undefined });
        fail(reason);
      } else fail(new Error('结果尚未确认，原整理请求已保留，请核查整理结果。'));
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const submit = () => {
    if (!draft?.preview) return;
    void send({
      method: 'library.organize',
      input: { libraryId, requestId: crypto.randomUUID(), changes: draft.preview },
    });
  };
  const check = async () => {
    const latest = current(),
      request = latest?.pending;
    if (!latest || !request || lock.current || !enabled || !readable) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await client.call('library.organizationResult', {
        libraryId,
        requestId: request.input.requestId,
      });
      if (result.libraryId !== libraryId || result.outcome.requestId !== request.input.requestId)
        throw new Error('核查结果与本次整理不一致，原请求已保留。');
      if (result.outcome.state === 'notFound')
        throw new Error('尚未查到原整理结果，请保留记录并继续核查。');
      finish(request, latest.generation, result.outcome);
    } catch (reason) {
      fail(reason);
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const readEdit = async (offset = 0) => {
    const latest = current();
    if (
      latest?.receipt?.state !== 'committed' ||
      latest.pending ||
      lock.current ||
      !enabled ||
      !readable ||
      editBusy
    )
      return;
    const token = ++detailReading.current;
    setEditBusy(true);
    setEditError('');
    try {
      if (offset && !edit) return;
      const page =
        offset && edit
          ? await client.call('library.organizationEdit', {
              libraryId,
              editRequestId: latest.receipt.requestId,
              offset,
              limit: PAGE,
              expectedEditRevision: edit.editRevision,
            })
          : await client.call('library.organizationEdit', {
              libraryId,
              editRequestId: latest.receipt.requestId,
              offset: 0,
              limit: PAGE,
            });
      if (page.libraryId !== libraryId || page.editRequestId !== latest.receipt.requestId)
        throw new Error('整理明细与本次结果不一致。');
      const missing = [
        ...new Set(
          page.changes.filter((row) => row.field === 'collectionIds').map((row) => row.value),
        ),
      ];
      const titles = await Promise.all(
        missing.map(async (id) => {
          try {
            return [
              id,
              (await client.call('library.collection', { libraryId, collectionId: id })).name,
            ] as const;
          } catch {
            return [id, '集合不可读取'] as const;
          }
        }),
      );
      if (
        token !== detailReading.current ||
        current()?.generation !== latest.generation ||
        !mounted.current
      )
        return;
      setEdit(page);
      setEditOffset(offset);
      setNames(Object.fromEntries(titles));
    } catch (reason) {
      if (token === detailReading.current && mounted.current) {
        setEdit(undefined);
        setEditError(messageOf(reason));
      }
    } finally {
      if (mounted.current) setEditBusy(false);
    }
  };
  const revert = () => {
    if (
      !draft?.receipt ||
      !edit ||
      editBusy ||
      lock.current ||
      edit.originLibraryId !== libraryId ||
      !edit.eligibility.eligible ||
      edit.position === 'unchanged'
    )
      return;
    void send({
      method: 'library.revertOrganization',
      input: {
        libraryId,
        requestId: crypto.randomUUID(),
        editRequestId: draft.receipt.requestId,
        expectedEditRevision: edit.editRevision,
        direction: edit.position === 'applied' ? 'undo' : 'redo',
      },
    });
  };

  const refreshEdit = useEffectEvent(() => {
    void readEdit();
  });
  useEffect(() => {
    if (open && draft?.receipt?.state === 'committed' && !draft.pending && enabled && readable)
      refreshEdit();
  }, [open, draft?.receipt?.state, draft?.pending, enabled, readable]);

  const locked = busy || !!draft?.pending || !!draft?.receipt;
  let differences: ReturnType<typeof planOrganization>['differences'] = [];
  if (draft?.preview) {
    try {
      differences = planOrganization(
        libraryId,
        draft.generation,
        draft.items,
        draft.intent,
      ).differences;
    } catch {
      /* 恢复校验与预览生成负责报告无效输入。 */
    }
  }
  const titleOf = (id: string) =>
    draft?.items.find((item) => item.sourceId === id)?.title || '文献不可读取';
  const unchangedItems =
    draft?.items.filter((item) => !differences.some((row) => row.sourceId === item.sourceId)) ?? [];
  const displayValue = (field: 'tags' | 'collectionIds', value: string) =>
    field === 'tags' ? value : names[value] || draft?.names[value] || '集合名称未读取';
  const receipt = draft?.auditReceipt ?? draft?.actionReceipt ?? draft?.receipt;

  return (
    <>
      <button
        type="button"
        className="icon-btn icon-btn--sm icon-btn--bordered"
        title={draft?.pending ? '核查文献整理' : '整理所选文献'}
        aria-label={draft?.pending ? '核查文献整理' : '整理所选文献'}
        disabled={!draft && !corrupt && (!selection.length || !enabled || !readable)}
        onClick={() => {
          setOpen(true);
          if (!draft && !corrupt) void prepare(true);
        }}
      >
        <IconLayers />
      </button>
      {open ? (
        <Dialog title="整理所选文献" onClose={close}>
          {error ? <p role="alert">{error}</p> : null}
          {draft ? (
            <>
              <p role="status" aria-label="整理范围">
                本次整理 {draft.items.length} 篇文献，仅限打开时的选择。
              </p>
              <details>
                <summary>查看本次文献</summary>
                <ul>
                  {draft.items.map((item) => (
                    <li key={item.sourceId}>{item.title}</li>
                  ))}
                </ul>
              </details>
              {draft.pending ? <p role="status">整理结果待核查；关闭界面仍保留原请求。</p> : null}
              {!draft.receipt ? (
                <fieldset className="ui-form" disabled={locked || !enabled || !readable}>
                  <legend>指定增减内容</legend>
                  <label>
                    整理内容
                    <select
                      aria-label="整理内容"
                      value={field}
                      onChange={(event) =>
                        updateEntry({ field: event.target.value as typeof field })
                      }
                    >
                      <option value="tags">标签</option>
                      <option value="collectionIds">集合成员</option>
                    </select>
                  </label>
                  <label>
                    整理动作
                    <select
                      aria-label="整理动作"
                      value={direction}
                      onChange={(event) =>
                        updateEntry({ direction: event.target.value as typeof direction })
                      }
                    >
                      <option value="add">添加</option>
                      <option value="remove">移除</option>
                    </select>
                  </label>
                  {field === 'tags' ? (
                    <div className="ui-actions">
                      <label>
                        标签值
                        <input
                          aria-label="整理标签值"
                          value={tag}
                          maxLength={100}
                          onChange={(event) => setTag(event.target.value)}
                        />
                      </label>
                      <button type="button" className="btn" onClick={() => addValue(tag)}>
                        加入整理内容
                      </button>
                    </div>
                  ) : (
                    <CollectionBrowser
                      client={client}
                      libraryId={libraryId}
                      enabled={enabled}
                      readable={readable}
                      disabled={locked}
                      refresh={0}
                      selectionLabel="选择整理集合"
                      onChoose={(collection) => addValue(collection.id, collection.name)}
                    />
                  )}
                  <ul aria-label="已指定整理内容">
                    {(['tags', 'collectionIds'] as const).flatMap((kind) =>
                      (['add', 'remove'] as const).flatMap((action) =>
                        draft.intent[kind][action].map((value) => (
                          <li key={`${kind}:${action}:${value}`}>
                            {action === 'add' ? '添加' : '移除'}
                            {kind === 'tags' ? '标签' : '集合'}：
                            {kind === 'tags' ? value : draft.names[value] || '集合名称未读取'}
                            <button
                              type="button"
                              className="btn btn-sm"
                              aria-label={`取消${action === 'add' ? '添加' : '移除'} ${kind === 'tags' ? value : draft.names[value] || '集合'}`}
                              onClick={() =>
                                updateIntent({
                                  ...draft.intent,
                                  [kind]: {
                                    ...draft.intent[kind],
                                    [action]: draft.intent[kind][action].filter(
                                      (item) => item !== value,
                                    ),
                                  },
                                })
                              }
                            >
                              取消
                            </button>
                          </li>
                        )),
                      ),
                    )}
                  </ul>
                  <div className="ui-actions">
                    <button type="button" className="btn" onClick={preview}>
                      预览整理
                    </button>
                    <button type="button" className="btn" onClick={() => void prepare(false, true)}>
                      重新读取所选文献
                    </button>
                  </div>
                </fieldset>
              ) : null}
              {draft.preview && !draft.receipt ? (
                <section aria-label="整理预览">
                  <p>
                    {differences.length
                      ? `共 ${differences.length} 项实际增减`
                      : '所有文献均未变。'}
                  </p>
                  {unchangedItems.length ? (
                    <p>未变文献：{unchangedItems.map((item) => item.title).join('、')}</p>
                  ) : null}
                  <ul>
                    {differences.slice(previewOffset, previewOffset + PAGE).map((row) => (
                      <li key={`${row.sourceId}:${row.field}:${row.value}`}>
                        {titleOf(row.sourceId)} · {row.after ? '添加' : '移除'}
                        {row.field === 'tags' ? '标签' : '集合'}：
                        {displayValue(row.field, row.value)}
                      </li>
                    ))}
                  </ul>
                  <div className="ui-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={previewOffset === 0}
                      onClick={() => setPreviewOffset((offset) => Math.max(0, offset - PAGE))}
                    >
                      上一页预览
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={previewOffset + PAGE >= differences.length}
                      onClick={() => setPreviewOffset((offset) => offset + PAGE)}
                    >
                      下一页预览
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={locked || !enabled || !readable || !writable}
                      onClick={submit}
                    >
                      确认整理
                    </button>
                  </div>
                </section>
              ) : null}
              {receipt ? (
                <section aria-label="文献整理结果">
                  <p role="status">
                    {receipt.libraryId !== libraryId
                      ? '此记录来自原库，仅供审计。'
                      : receipt.state === 'committed'
                        ? '本次操作已确认。'
                        : '整组整理未应用。'}
                  </p>
                  {receipt.error ? <p role="alert">{receipt.error.message}</p> : null}
                  <ul>
                    {receipt.results.map((result) => (
                      <li key={result.sourceId}>
                        {titleOf(result.sourceId)} · {labels[result.status]}
                        {'error' in result && result.error ? `：${result.error.message}` : ''}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <div className="ui-actions">
                {draft.pending ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || !enabled || !readable}
                    onClick={() => void check()}
                  >
                    核查整理结果
                  </button>
                ) : null}
                {draft.receipt?.state === 'committed' ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={editBusy || busy || !!draft.pending || !enabled || !readable}
                    onClick={() => void readEdit()}
                  >
                    查看本次差异
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !!draft.pending || !selection.length || !enabled || !readable}
                  onClick={() => setConfirm(true)}
                >
                  开始新一轮
                </button>
              </div>
              {editError ? <p role="alert">{editError}</p> : null}
              {edit ? (
                <section aria-label="本次组织差异">
                  <p role="status">
                    {edit.originLibraryId !== libraryId
                      ? '此记录来自原库，仅供审计。'
                      : edit.position === 'undone'
                        ? '本次整理已撤销。'
                        : edit.position === 'unchanged'
                          ? '本次整理没有实际变化。'
                          : '本次整理已应用。'}
                  </p>
                  {!edit.eligibility.eligible ? (
                    <p>
                      {edit.eligibility.error?.message ||
                        '当前不能撤销或重做，请核对文献后续变化。'}
                    </p>
                  ) : null}
                  <ul>
                    {edit.eligibility.blocked.map((item) => (
                      <li key={item.sourceId}>
                        {titleOf(item.sourceId)} · {item.error.message}
                      </li>
                    ))}
                  </ul>
                  <ul>
                    {edit.changes.map((row) => (
                      <li key={`${row.sourceId}:${row.field}:${row.value}`}>
                        {titleOf(row.sourceId)} · {row.after ? '添加' : '移除'}
                        {row.field === 'tags' ? '标签' : '集合'}：
                        {displayValue(row.field, row.value)}
                      </li>
                    ))}
                  </ul>
                  <div className="ui-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={
                        !editOffset || editBusy || busy || !!draft.pending || !enabled || !readable
                      }
                      onClick={() => void readEdit()}
                    >
                      返回首批差异
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={
                        edit.nextOffset === undefined ||
                        editBusy ||
                        busy ||
                        !!draft.pending ||
                        !enabled ||
                        !readable
                      }
                      onClick={() => void readEdit(edit.nextOffset)}
                    >
                      下一页差异
                    </button>
                    {edit.position !== 'unchanged' && edit.originLibraryId === libraryId ? (
                      <button
                        type="button"
                        className="btn"
                        disabled={
                          !edit.eligibility.eligible ||
                          editBusy ||
                          busy ||
                          !!draft.pending ||
                          !enabled ||
                          !readable ||
                          !writable
                        }
                        onClick={revert}
                      >
                        {edit.position === 'applied' ? '撤销本次整理' : '重做本次整理'}
                      </button>
                    ) : null}
                  </div>
                </section>
              ) : null}
              {confirm ? (
                <ConfirmAction
                  description="将使用当前选择，替换本地整理输入及本次结果入口。"
                  confirmLabel="使用当前选择"
                  cancelLabel="保留本次整理"
                  busy={busy}
                  onCancel={() => setConfirm(false)}
                  onConfirm={async () => {
                    setConfirm(false);
                    await prepare(true);
                    return true;
                  }}
                />
              ) : null}
            </>
          ) : busy ? (
            <p role="status">正在读取所选文献…</p>
          ) : null}
        </Dialog>
      ) : null}
    </>
  );
}
