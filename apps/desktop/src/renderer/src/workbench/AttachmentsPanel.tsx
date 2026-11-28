import type { KernelClient } from '@scholoom/client';
import {
  AttachmentImport as SharedAttachmentImport,
  AttachmentsPanel as SharedAttachmentsPanel,
  type TrackDownload,
} from '@scholoom/library-ui/workbench';
import type { LibraryAttachment, LibraryBatch, LibraryInputs } from '@scholoom/protocol';
import { useMemo, useState } from 'react';
import { AttachmentDetailsEditor } from './library/AttachmentDetailsEditor';
import { AttachmentTrashActions } from './library/TrashActions';
import { ReadingRecordsPanel } from './ReadingRecordsPanel';
import { readerKindForName } from './reader-material';

const PURPOSES = ['正文', '补充材料'] as const;
const PURPOSE_OPTIONS = PURPOSES.map((value) => ({ value, label: value }));
const STORAGE_OPTIONS = [
  { value: 'managed' as const, label: '托管副本（复制入库）' },
  { value: 'linked' as const, label: '外链原件（只登记位置）' },
];
const READER_LABEL = { pdf: 'PDF', epub: 'EPUB', html: '网页', image: '图片' } as const;
const MANAGE_HINT = '每行一份本机绝对路径，最多 100 份；按文件名建立待核对题录，外链只登记原位置。';
const INDEPENDENT_HINT =
  '每行一份本机绝对路径，最多 100 份；导入为独立附件，不创建题录，外链只登记原位置。';
const ATTACH_HINT = '每行一份本机绝对路径，最多 100 份；附件加入当前题录，外链只登记原位置。';
/** 已知来源名：产品内的人工摄取批次沿用同一标识。 */
const ORIGIN = 'workbench-files';

/** 库读取端口：方法名与协议一致；身份稳定以免重复取数。 */
function useLibraryReads(client: KernelClient) {
  return useMemo(
    () => ({
      'library.attachments': (input: LibraryInputs['library.attachments']) =>
        client.call('library.attachments', input),
      'library.readAttachment': (input: LibraryInputs['library.readAttachment']) =>
        client.call('library.readAttachment', input),
    }),
    [client],
  );
}

/** 库写入口：只暴露人工摄取操作。 */
function useLibraryWrites(client: KernelClient) {
  return useMemo(
    () => ({
      'library.importFiles': (input: LibraryInputs['library.importFiles']) =>
        client.call('library.importFiles', input),
    }),
    [client],
  );
}

/** 产品已知的导入方式、版本标签与表单说明。 */
function useImportChoices(sourceId: string | null | undefined) {
  const [independent, setIndependent] = useState(false);
  const [version, setVersion] = useState('unspecified');
  const target = sourceId === undefined ? (independent ? null : undefined) : sourceId;
  const controls = (
    <>
      {sourceId === undefined ? (
        <label>
          导入方式
          <select
            aria-label="导入方式"
            value={independent ? 'independent' : 'candidate'}
            onChange={(event) => setIndependent(event.target.value === 'independent')}
          >
            <option value="candidate">待核对题录</option>
            <option value="independent">独立附件</option>
          </select>
        </label>
      ) : null}
      {sourceId ? null : (
        <label>
          版本标签
          <input
            aria-label="附件版本标签"
            value={version}
            onChange={(event) => setVersion(event.target.value)}
          />
        </label>
      )}
    </>
  );
  return {
    target,
    version,
    controls,
    hint: target === null ? INDEPENDENT_HINT : sourceId ? ATTACH_HINT : MANAGE_HINT,
  };
}

/**
 * 本机路径摄取表单的产品适配：省略题录时兼容按文件名建立候选，传 null 时导入独立附件，指定题录时为其添加附件。
 * 批次回执交给调用方接入既有批次结果区。
 */
export function AttachmentImport({
  client,
  enabled,
  writable,
  sourceId,
  onBatch,
  onError,
}: {
  client: KernelClient;
  enabled: boolean;
  writable: boolean;
  sourceId?: string | null;
  onBatch: (batch: LibraryBatch) => void;
  onError?: (message: string) => void;
}) {
  const writes = useLibraryWrites(client);
  const choices = useImportChoices(sourceId);
  return (
    <SharedAttachmentImport
      importFiles={writes['library.importFiles']}
      scope={client.getSnapshot().status?.dataDirectory ?? ''}
      enabled={enabled}
      writable={writable}
      sourceId={choices.target}
      purposes={PURPOSE_OPTIONS}
      storages={STORAGE_OPTIONS}
      version={choices.version}
      origin={ORIGIN}
      hint={choices.hint}
      onBatch={onBatch}
      onError={onError}
      controls={choices.controls}
    />
  );
}

/**
 * 所选题录的附件分页：产品只补上阅读、原件打开、信息更正、重新定位、回收与结果提示，
 * 取数、下载与托管导入由共享附件面板承担。
 */
export function AttachmentsPanel({
  client,
  libraryId,
  enabled,
  readable,
  writable,
  sourceId,
  tick,
  onBatch,
  onOpenResource,
  trackDownload,
}: {
  client: KernelClient;
  libraryId?: string | undefined;
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  sourceId: string | null;
  tick: number;
  onBatch: (batch: LibraryBatch) => void;
  onOpenResource?: ((material: LibraryAttachment) => void) | undefined;
  trackDownload?: TrackDownload | undefined;
}) {
  const reads = useLibraryReads(client);
  const writes = useLibraryWrites(client);
  const choices = useImportChoices(sourceId);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState('');
  const [recordsTarget, setRecordsTarget] = useState<{
    sourceId: string | null;
    attachmentId: string;
  }>();
  const [notice, setNotice] = useState<{ sourceId: string | null; message: string }>();

  const relocate = (attachment: LibraryAttachment, path: string, refresh: () => void) => {
    if (!path) throw new Error('请先填写外链的新本机路径。');
    return client
      .call('library.relocateAttachment', { attachmentId: attachment.id, path })
      .then(() => refresh());
  };

  return (
    <SharedAttachmentsPanel
      reads={reads}
      importFiles={writes['library.importFiles']}
      enabled={enabled}
      readable={readable}
      writable={writable}
      sourceId={sourceId}
      tick={tick}
      onBatch={onBatch}
      trackDownload={trackDownload}
      notice={
        notice?.sourceId === sourceId ? (
          <p role="status" aria-label="附件信息结果">
            {notice.message}
          </p>
        ) : null
      }
      importOptions={{
        purposes: PURPOSE_OPTIONS,
        storages: STORAGE_OPTIONS,
        version: choices.version,
        origin: ORIGIN,
        hint: choices.hint,
        controls: choices.controls,
      }}
      rowActions={(attachment, context) => {
        // 阅读格式按导入原文件名判断，显示与下载名仍用可编辑显示名。
        const readerKind = readerKindForName(attachment.originalName);
        const kindLabel = readerKind ? READER_LABEL[readerKind] : '文本';
        return (
          <>
            {onOpenResource ? (
              <button
                type="button"
                className="btn"
                aria-label={`打开 ${kindLabel} ${attachment.name}`}
                disabled={!readable}
                onClick={() => onOpenResource(attachment)}
              >
                打开 {kindLabel}
              </button>
            ) : null}
            <button
              type="button"
              className="btn"
              aria-label={`阅读记录 ${attachment.name}`}
              aria-expanded={
                recordsTarget?.sourceId === sourceId && recordsTarget.attachmentId === attachment.id
              }
              disabled={!readable || !libraryId}
              onClick={() =>
                setRecordsTarget((current) =>
                  current?.sourceId === sourceId && current.attachmentId === attachment.id
                    ? undefined
                    : { sourceId, attachmentId: attachment.id },
                )
              }
            >
              阅读记录
            </button>
            <button
              type="button"
              className="btn"
              aria-label={`编辑信息 ${attachment.name}`}
              aria-expanded={editing === attachment.id}
              disabled={!readable}
              onClick={() =>
                setEditing((current) => (current === attachment.id ? '' : attachment.id))
              }
            >
              编辑信息
            </button>
            {attachment.storage === 'linked' ? (
              <>
                <label>
                  新路径
                  <input
                    aria-label={`新路径 ${attachment.name}`}
                    value={targets[attachment.id] ?? ''}
                    onChange={(event) =>
                      setTargets((chosen) => ({
                        ...chosen,
                        [attachment.id]: event.target.value,
                      }))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="btn"
                  aria-label={`重新定位 ${attachment.name}`}
                  disabled={!writable || context.busy}
                  onClick={() =>
                    context.run(() =>
                      relocate(attachment, (targets[attachment.id] ?? '').trim(), context.refresh),
                    )
                  }
                >
                  重新定位
                </button>
              </>
            ) : null}
            <AttachmentTrashActions
              key={`${attachment.id}:${attachment.materialVersionId}`}
              client={client}
              target={{ kind: 'attachment', id: attachment.id }}
              title={attachment.name}
              writable={writable && readable}
              onChanged={context.refresh}
            />
          </>
        );
      }}
      rowDetails={(attachment, context) => (
        <>
          {editing === attachment.id && libraryId ? (
            <AttachmentDetailsEditor
              key={`${libraryId}:${attachment.id}`}
              client={client}
              libraryId={libraryId}
              attachment={attachment}
              enabled={enabled}
              readable={readable}
              writable={writable}
              onChanged={context.refresh}
              onNotice={(message) => {
                // 迟到结果只写回它发起时的对象与授权代次。
                if (context.isCurrent()) setNotice({ sourceId, message });
              }}
            />
          ) : null}
          {recordsTarget?.sourceId === sourceId && recordsTarget.attachmentId === attachment.id ? (
            <ReadingRecordsPanel
              key={`${client.getSnapshot().status?.dataDirectory ?? ''}:${attachment.id}:${attachment.materialVersionId}`}
              client={client}
              enabled={enabled}
              readable={readable}
              writable={writable}
              attachment={attachment}
              tick={tick}
            />
          ) : null}
        </>
      )}
    />
  );
}
