import type { LibraryAttachment, LibraryBatch } from '@scholoom/protocol/library';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AttachmentImport, type AttachmentImportOptions } from './AttachmentImport.js';
import { attachmentResource, type LibraryAttachmentTarget } from './attachment-resource.js';
import type { TrackDownload } from './download-feedback.js';
import type { LibraryReads, LibraryWrites } from './ports.js';

/** 读取端口：面板只使用当前库实例允许的附件读取操作。 */
export type AttachmentReads = Pick<LibraryReads, 'library.attachments' | 'library.readAttachment'>;

const PAGE = 25;
/** 与协议 library.readAttachment 的分段上限一致：一次下载只读取有界片段。 */
const SEGMENT = 262144;
/** 与单份材料摄取上限一致，避免把整库材料读入内存。 */
const DOWNLOAD_LIMIT = 128 * 1024 * 1024;
const ATTACHMENT_STATE: Record<LibraryAttachment['state'], { label: string; pill: string }> = {
  available: { label: '可读', pill: 'pill--run' },
  missing: { label: '缺失', pill: 'pill--idle' },
  changed: { label: '内容已变', pill: 'pill--idle' },
  unavailable: { label: '不可用', pill: 'pill--idle' },
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';
const bytesOfBase64 = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

/** 行内已知动作可用的刷新与忙碌状态。 */
export interface AttachmentRowContext {
  /** 重新读取当前页。 */
  refresh: () => void;
  /** 本行是否有进行中的共享操作。 */
  busy: boolean;
  /** 本行所属画面是否仍是当前画面；异步回调写回前应核对。 */
  isCurrent: () => boolean;
  /** 执行行内异步动作；共享面板负责忙碌状态与错误呈现。 */
  run: (action: () => Promise<void>) => void;
}

/** 行内已知动作或扩展内容。 */
export type AttachmentRowSlot = (
  attachment: LibraryAttachment,
  context: AttachmentRowContext,
) => ReactNode;

export interface AttachmentsPanelProps {
  /** 当前绑定库的身份；打开原件要求附件实际来源与之一致。 */
  libraryId?: string | undefined;
  /** 当前库实例的读取端口；身份需稳定，避免重复取数。 */
  reads: AttachmentReads;
  /** 当前库实例的人工摄取入口；省略时不显示导入区。 */
  importFiles?: LibraryWrites['library.importFiles'] | undefined;
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  /** 题录身份；null 表示独立附件。 */
  sourceId: string | null;
  /** 宿主刷新计数。 */
  tick?: number | undefined;
  /** 导入批次回执。 */
  onBatch?: ((batch: LibraryBatch) => void) | undefined;
  /** 行内已知动作。 */
  rowActions?: AttachmentRowSlot | undefined;
  /** 宿主可为当前库中来源一致的附件提供查看。 */
  onOpenAttachment?: ((target: LibraryAttachmentTarget) => void | Promise<void>) | undefined;
  /** 行内已知扩展内容。 */
  rowDetails?: AttachmentRowSlot | undefined;
  /** 宿主导入区的已知选项与名称。 */
  importOptions?: AttachmentImportOptions | undefined;
  /** 面板顶部的已知提示。 */
  notice?: ReactNode | undefined;
  trackDownload?: TrackDownload | undefined;
}

/**
 * 题录附件分页：登记只是登记，实际状态只来自有界附件请求；
 * 下载仅在用户点击后逐段读取，不随浏览加载全文。
 * 已读取的页面只对产生它的实例、端口、题录与授权有效，迟到结果不回写到新画面。
 */
export function AttachmentsPanel({
  libraryId,
  reads,
  importFiles,
  enabled,
  readable,
  writable,
  sourceId,
  tick = 0,
  onBatch,
  rowActions,
  onOpenAttachment,
  rowDetails,
  importOptions,
  notice,
  trackDownload,
}: AttachmentsPanelProps) {
  const [paging, setPaging] = useState<{ sourceId: string | null; offsets: number[] }>({
    sourceId,
    offsets: [0],
  });
  const offsets = paging.sourceId === sourceId ? paging.offsets : [0];
  const offset = offsets.at(-1) ?? 0;
  const [reload, setReload] = useState(0);
  const [received, setReceived] = useState<{
    identity: string;
    attachments?: LibraryAttachment[];
    nextOffset?: number;
    error?: string;
  }>();
  const [busy, setBusy] = useState<{ epoch: number; id: string }>();
  const [rowError, setRowError] = useState<{ epoch: number; id: string; message: string }>();
  const urlRef = useRef('');
  const live = useRef(true);
  /**
   * 画面身份随实例、端口、题录与读取授权推进代次；重选同一题录仍是新画面，
   * 因此迟到结果与行内动作不会覆盖它。
   */
  const instance = useRef({ reads, libraryId, readable, sourceId, epoch: 0 });
  const tracked = instance.current;
  if (
    tracked.reads !== reads ||
    tracked.libraryId !== libraryId ||
    tracked.readable !== readable ||
    tracked.sourceId !== sourceId
  ) {
    instance.current = { reads, libraryId, readable, sourceId, epoch: tracked.epoch + 1 };
  }
  const epoch = instance.current.epoch;
  const identity = `${String(epoch)}:${String(offset)}`;
  /** 卸载、已切换画面或已撤销读取后，迟到回执不再驱动当前画面或新下载。 */
  const stale = (seen: string | number) => !live.current || instance.current.epoch !== seen;

  // 刷新沿用当前页，旧画面或旧页的迟到结果不回写。端口与授权在身份中，无需另列依赖。
  // biome-ignore lint/correctness/useExhaustiveDependencies: identity covers instance, source, offset, authorization and reload.
  useEffect(() => {
    if (!readable) return;
    let active = true;
    void reads['library.attachments']({ sourceId, offset, limit: PAGE }).then(
      (value) => {
        if (!active) return;
        setReceived({
          identity,
          attachments: value.attachments,
          ...(value.nextOffset === undefined ? {} : { nextOffset: value.nextOffset }),
        });
      },
      (reason: unknown) => {
        if (active) setReceived({ identity, error: messageOf(reason) });
      },
    );
    return () => {
      active = false;
    };
  }, [tick, reload, identity]);

  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = '';
    };
  }, []);

  const current = received?.identity === identity ? received : undefined;
  const attachments = current?.attachments ?? [];
  // 忙碌标记只对发起它的那一代有效；新画面不继承旧行的忙碌状态。
  const busyId = busy?.epoch === epoch ? busy.id : '';

  const release = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = '';
  };
  /** 刷新只对发起它的那一代有效；旧行回调不会重读新画面。 */
  const refresh = (seen: number) => {
    if (stale(seen)) return;
    setReload((value) => value + 1);
  };
  const run = (id: string, action: () => Promise<void>) => {
    const seen = epoch;
    setRowError(undefined);
    setBusy({ epoch: seen, id });
    // 宿主动作可能在返回 Promise 前就抛出，统一转成拒绝再交给本行错误区。
    void Promise.resolve()
      .then(action)
      .catch((reason: unknown) => {
        if (stale(seen)) return;
        setRowError({ epoch: seen, id, message: messageOf(reason) });
      })
      .finally(() => {
        if (!live.current) return;
        // 旧请求只清理自己占用的行，不影响同一代里的其他行。
        setBusy((current) => (current?.epoch === seen && current.id === id ? undefined : current));
      });
  };

  const download = (attachment: LibraryAttachment) => {
    const finish = trackDownload?.();
    run(attachment.id, () =>
      deliver(attachment).then(
        () => finish?.(),
        (reason) => {
          finish?.(reason);
          if (
            finish &&
            reason &&
            typeof reason === 'object' &&
            'code' in reason &&
            reason.code === 'permissionDenied'
          )
            return;
          throw reason;
        },
      ),
    );
  };

  const open = (attachment: LibraryAttachment) => {
    if (!onOpenAttachment) return;
    run(attachment.id, async () => {
      if (stale(epoch)) return;
      await onOpenAttachment(attachmentResource(attachment));
    });
  };

  const deliver = async (attachment: LibraryAttachment) => {
    const seen = epoch;
    if (attachment.byteLength > DOWNLOAD_LIMIT) throw new Error('附件超过 128MiB 下载上限。');
    const parts: BlobPart[] = [];
    let length = 0;
    let position = 0;
    for (;;) {
      // 已切换画面、撤销读取或卸载时停止读取，也不再启动新的下载。
      if (stale(seen)) return;
      const page = await reads['library.readAttachment']({
        attachmentId: attachment.id,
        offset: position,
        limit: SEGMENT,
      });
      if (stale(seen)) return;
      if (page.attachmentId !== attachment.id) throw new Error('附件身份与请求不符，已停止下载。');
      if (page.materialVersionId !== attachment.materialVersionId)
        throw new Error('附件内容在下载期间变化，已保留原条目。');
      if (page.byteLength !== attachment.byteLength)
        throw new Error('附件长度与登记不符，已停止下载。');
      if (page.offset !== position) throw new Error('附件读取位置未推进，已停止下载。');
      const chunk = bytesOfBase64(page.base64);
      if (chunk.length !== Math.min(SEGMENT, page.byteLength - position))
        throw new Error('附件读取长度与登记不符，已停止下载。');
      length += chunk.length;
      parts.push(chunk);
      const next = page.nextOffset;
      if (next === undefined) break;
      // 后续位置必须与本次已读长度一致，且必须真正前进并仍留在登记长度之内。
      if (next !== position + chunk.length || next <= position || next >= page.byteLength)
        throw new Error('附件读取位置未推进，已停止下载。');
      position = next;
    }
    // 最后一次读取之后仍可能已切换画面或撤销读取；此时不交付任何文件。
    if (stale(seen)) return;
    if (length !== attachment.byteLength) throw new Error('附件读取不完整，已停止下载。');
    release();
    const url = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }));
    urlRef.current = url;
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.name;
    link.click();
  };

  return (
    <fieldset className="project-controls" disabled={!enabled}>
      {current?.error ? (
        <p className="business-error" role="alert">
          {current.error}
        </p>
      ) : null}
      {notice}
      {current ? null : (
        <p className="empty-hint">{readable ? '正在读取附件…' : '需先授权库读取。'}</p>
      )}
      {current && !attachments.length ? (
        <p className="empty-hint">{sourceId === null ? '还没有独立附件' : '该题录还没有附件'}</p>
      ) : null}
      <ul>
        {attachments.map((attachment) => {
          const context: AttachmentRowContext = {
            refresh: () => refresh(epoch),
            busy: busyId === attachment.id,
            isCurrent: () => !stale(epoch),
            run: (action) => run(attachment.id, action),
          };
          return (
            <li key={attachment.id}>
              {attachment.name} · {attachment.purpose} ·{' '}
              {attachment.storage === 'managed' ? '托管副本' : '外链原件'} · {attachment.byteLength}{' '}
              字节{' '}
              <span className={`pill ${ATTACHMENT_STATE[attachment.state].pill}`}>
                {ATTACHMENT_STATE[attachment.state].label}
              </span>
              {attachment.error ? ` · ${attachment.error.message}` : ''}
              <div className="file-view-controls">
                {onOpenAttachment && libraryId && attachment.libraryId === libraryId ? (
                  <button
                    type="button"
                    className="btn"
                    aria-label={`打开原件 ${attachment.name}`}
                    disabled={!readable || busyId === attachment.id}
                    onClick={() => open(attachment)}
                  >
                    打开原件
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn"
                  aria-label={`下载 ${attachment.name}`}
                  disabled={!readable || busyId === attachment.id}
                  onClick={() => download(attachment)}
                >
                  下载
                </button>
                {rowActions?.(attachment, context)}
              </div>
              {rowError?.epoch === epoch && rowError.id === attachment.id ? (
                <p className="business-error" role="alert">
                  {rowError.message}
                </p>
              ) : null}
              {rowDetails?.(attachment, context)}
            </li>
          );
        })}
      </ul>
      <div className="file-view-controls">
        <button
          type="button"
          className="btn"
          disabled={!readable}
          onClick={() => setReload((value) => value + 1)}
        >
          重新读取附件
        </button>
        <button
          type="button"
          className="btn"
          disabled={!readable || offsets.length < 2}
          onClick={() => setPaging({ sourceId, offsets: offsets.slice(0, -1) })}
        >
          上一页附件
        </button>
        <button
          type="button"
          className="btn"
          disabled={!readable || current?.nextOffset === undefined}
          onClick={() => {
            const next = current?.nextOffset;
            if (next !== undefined) setPaging({ sourceId, offsets: [...offsets, next] });
          }}
        >
          下一页附件
        </button>
      </div>
      {importFiles ? (
        <details>
          <summary>添加本地附件</summary>
          <AttachmentImport
            {...importOptions}
            importFiles={importFiles}
            scope={`${String(epoch)}:${sourceId ?? 'independent'}`}
            enabled={enabled}
            writable={writable}
            sourceId={sourceId}
            onBatch={onBatch ?? (() => {})}
          />
        </details>
      ) : null}
    </fieldset>
  );
}
