import type { LibraryBatch } from '@scholoom/protocol/library';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { LibraryWrites } from './ports.js';

/** 宿主已知的用途选项。 */
export interface AttachmentImportOption {
  value: string;
  label: string;
}

/** 宿主已知的托管方式选项。 */
export interface AttachmentImportStorage {
  value: 'managed' | 'linked';
  label: string;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : '操作未完成，请核对当前状态。';

const pathsOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** 提交名称按摄取目标给出，宿主可另行指定。 */
const labelFor = (sourceId: string | null | undefined) =>
  sourceId === null ? '导入独立附件' : sourceId ? '添加附件' : '导入文件批次';

export interface AttachmentImportProps {
  /** 当前库实例的人工摄取入口；端口身份变化即新的目标。 */
  importFiles: LibraryWrites['library.importFiles'];
  /** 实例与对象标识；同一实例内对象往返也会推进代次。 */
  scope: string;
  enabled: boolean;
  writable: boolean;
  /** 摄取目标：题录身份挂接；null 导入独立附件；undefined 建立待核对题录。 */
  sourceId?: string | null | undefined;
  /** 已知用途选项；省略时不显示用途选择。 */
  purposes?: readonly AttachmentImportOption[] | undefined;
  /** 已知托管方式；省略时只托管副本。 */
  storages?: readonly AttachmentImportStorage[] | undefined;
  /** 用途初值；省略时取已知用途首项。 */
  purpose?: string | undefined;
  /** 托管方式初值；默认托管副本。 */
  storage?: 'managed' | 'linked' | undefined;
  /** 版本标签；随请求提交。 */
  version?: string | undefined;
  /** 已知来源名。 */
  origin?: string | undefined;
  /** 提交按钮名称；省略时按摄取目标给出。 */
  submitLabel?: string | undefined;
  /** 表单说明。 */
  hint?: string | undefined;
  onBatch: (batch: LibraryBatch) => void;
  onError?: ((message: string) => void) | undefined;
  /** 宿主附加的已知选项与输入。 */
  controls?: ReactNode | undefined;
}

/** 面板交给导入区的宿主选项与名称。 */
export type AttachmentImportOptions = Omit<
  AttachmentImportProps,
  'importFiles' | 'scope' | 'enabled' | 'writable' | 'onBatch' | 'sourceId'
>;

/**
 * 本机路径摄取表单：省略题录时兼容按文件名建立候选，传 null 时导入独立附件，指定题录时为其添加附件。
 * 批次回执交给调用方接入既有批次结果区；回执只在提交时的实例、目标与端口仍然有效时交付。
 */
export function AttachmentImport({
  importFiles,
  scope,
  enabled,
  writable,
  sourceId,
  purposes,
  storages,
  purpose,
  storage,
  version,
  origin,
  submitLabel,
  hint,
  onBatch,
  onError,
  controls,
}: AttachmentImportProps) {
  const [paths, setPaths] = useState('');
  const [chosenPurpose, setChosenPurpose] = useState(
    () => purpose ?? purposes?.[0]?.value ?? '正文',
  );
  const [chosenStorage, setChosenStorage] = useState<'managed' | 'linked'>(storage ?? 'managed');
  const [busy, setBusy] = useState<{ epoch: number; value: boolean }>();
  const [failure, setFailure] = useState<{ epoch: number; message: string }>();
  const latestPaths = useRef(paths);
  latestPaths.current = paths;
  const live = useRef(true);
  /**
   * 实例、目标或端口任一变化都推进代次；只比较原值无法识别 A→B→A 的重选。
   * 代次在渲染期推进，迟到回执在下一次提交前即可判定失效，不依赖效果时机。
   */
  const tracked = useRef({ key: scope, sourceId, port: importFiles, epoch: 0 });
  if (
    tracked.current.key !== scope ||
    tracked.current.sourceId !== sourceId ||
    tracked.current.port !== importFiles
  ) {
    tracked.current = { key: scope, sourceId, port: importFiles, epoch: tracked.current.epoch + 1 };
  }
  const epoch = tracked.current.epoch;
  // 忙碌与失败只对发起它们的那一代有效；目标变化后新画面不继承旧状态。
  const isBusy = busy?.epoch === epoch && busy.value;
  const error = failure?.epoch === epoch ? failure.message : '';

  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const submit = () => {
    const submitted = paths;
    const submittedEpoch = epoch;
    const submittedSource = sourceId;
    const submittedPort = importFiles;
    if (onError) onError('');
    else setFailure(undefined);
    setBusy({ epoch: submittedEpoch, value: true });
    void (async () => {
      const list = pathsOf(submitted);
      if (!list.length) throw new Error('请先填写本机文件路径。');
      if (list.length > 100) throw new Error('一批最多摄取 100 份文件。');
      const batch = await submittedPort({
        batchId: crypto.randomUUID(),
        paths: list,
        purpose: chosenPurpose,
        storage: chosenStorage,
        version: (version ?? '').trim() || 'unspecified',
        origin: origin ?? 'library-ui',
        ...(submittedSource !== undefined ? { sourceId: submittedSource } : {}),
      });
      // 写入可能已完成，但实例、目标或端口已变化时，回执不写回当前画面。
      if (!live.current || tracked.current.epoch !== submittedEpoch) return;
      onBatch(batch);
      // 迟到回执只清空未再编辑的输入，等待期间的新输入保留。
      if (latestPaths.current === submitted) setPaths('');
    })()
      .catch((reason: unknown) => {
        if (!live.current || tracked.current.epoch !== submittedEpoch) return;
        if (onError) onError(messageOf(reason));
        else setFailure({ epoch: submittedEpoch, message: messageOf(reason) });
      })
      .finally(() => {
        if (!live.current) return;
        setBusy((current) =>
          current?.epoch === submittedEpoch ? { ...current, value: false } : current,
        );
      });
  };

  return (
    <>
      {error ? (
        <p className="business-error" role="alert">
          {error}
        </p>
      ) : null}
      <label>
        本机文件路径
        <textarea
          className="composer-input"
          aria-label="本机文件路径"
          rows={4}
          spellCheck={false}
          value={paths}
          onChange={(event) => setPaths(event.target.value)}
        />
      </label>
      {purposes?.length ? (
        <label>
          附件用途
          <select
            aria-label="附件用途"
            value={chosenPurpose}
            onChange={(event) => setChosenPurpose(event.target.value)}
          >
            {purposes.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {storages?.length ? (
        <label>
          托管方式
          <select
            aria-label="托管方式"
            value={chosenStorage}
            onChange={(event) =>
              setChosenStorage(event.target.value === 'linked' ? 'linked' : 'managed')
            }
          >
            {storages.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {controls}
      {hint ? <p>{hint}</p> : null}
      <button
        type="button"
        className="btn"
        disabled={!enabled || !writable || isBusy || !paths.trim()}
        onClick={submit}
      >
        {submitLabel ?? labelFor(sourceId)}
      </button>
    </>
  );
}
