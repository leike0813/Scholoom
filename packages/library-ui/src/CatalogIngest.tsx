import type { CslMetadata, LibraryBatch, LibraryInputs } from '@scholoom/protocol/library';
import { type Ref, useLayoutEffect, useRef, useState } from 'react';
import { CatalogItemForm } from './CatalogItemForm.js';
import { draftKey, type LibraryDrafts } from './drafts.js';
import type { LibraryWrites } from './ports.js';

const IMPORT_LIMIT = 262144;
const FORMATS = { csljson: 'CSL JSON', bibtex: 'BibTeX', ris: 'RIS' } as const;
type Format = NonNullable<LibraryInputs['library.ingest']['format']>;
const emptyMetadata = '{"title":""}';
const bytesOf = (text: string) => new TextEncoder().encode(text).length;

export function CatalogIngest({
  ingest,
  scope,
  drafts,
  writable,
  onBatch,
  onError,
  manualForm,
  titleRef,
  formats,
  legacyDraft,
}: {
  ingest: LibraryWrites['library.ingest'];
  scope: string;
  drafts: LibraryDrafts;
  writable: boolean;
  onBatch: (batch: LibraryBatch) => void;
  onError: (message: string) => void;
  manualForm?: Ref<HTMLDetailsElement>;
  titleRef?: Ref<HTMLInputElement>;
  formats?: readonly Format[];
  legacyDraft?: () => string;
}) {
  const importKey = draftKey(scope, 'import');
  const formatKey = draftKey(scope, 'import-format');
  const [metadataText, setMetadataText] = useState(emptyMetadata);
  const metadata = JSON.parse(metadataText) as CslMetadata;
  const [version, setVersion] = useState('published');
  const [importText, setImportText] = useState(() => drafts.read(importKey));
  const [storedFormat, setFormat] = useState(() => drafts.read(formatKey));
  const format = formats?.find((item) => item === storedFormat) ?? 'csljson';
  const [importVersion, setImportVersion] = useState('published');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const importEdit = useRef(0);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const submit = async (manual: boolean) => {
    if (!writable || busy) return;
    const json = manual
      ? JSON.stringify([{ ...metadata, title: metadata.title.trim() }])
      : importText;
    setBusy(true);
    onError('');
    try {
      if (bytesOf(json) > IMPORT_LIMIT) throw new Error('题录输入超过 256KiB 上限。');
      const batch = await ingest({
        batchId: crypto.randomUUID(),
        json,
        origin: manual ? 'workbench-manual' : 'workbench-import',
        version: manual ? version.trim() : importVersion.trim(),
        ...(manual ? {} : { format }),
      });
      if (!active.current) return;
      onBatch(batch);
      if (manual)
        setMetadataText((current) => (current === metadataText ? emptyMetadata : current));
    } catch (error) {
      if (active.current) onError(error instanceof Error ? error.message : '题录摄取未完成。');
    } finally {
      if (active.current) setBusy(false);
    }
  };
  const changeImport = (text: string) => {
    importEdit.current++;
    setImportText(text);
    drafts.write(importKey, text);
  };
  const selectFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const edit = ++importEdit.current;
    onError('');
    try {
      if (file.size > IMPORT_LIMIT) throw new Error('所选文件超过 256KiB 上限。');
      const text = await file.text();
      if (bytesOf(text) > IMPORT_LIMIT) throw new Error('所选文件超过 256KiB 上限。');
      if (active.current && edit === importEdit.current) changeImport(text);
    } catch (error) {
      if (active.current && edit === importEdit.current)
        onError(error instanceof Error ? error.message : '读取书目文件失败。');
    }
  };

  return (
    <>
      <details ref={manualForm}>
        <summary>手动建项</summary>
        <CatalogItemForm
          value={metadataText}
          onChange={setMetadataText}
          prefix=""
          titleRef={titleRef}
        />
        <label>
          版本标签
          <input
            aria-label="版本标签"
            value={version}
            onChange={(event) => setVersion(event.target.value)}
          />
        </label>
        <p>未知发表版本填 unspecified，不参与自动去重。</p>
        <button
          type="button"
          className="btn"
          disabled={!writable || busy || !metadata.title.trim()}
          onClick={() => void submit(true)}
        >
          创建题录
        </button>
      </details>
      <details>
        <summary>{format === 'csljson' ? 'CSL JSON 导入' : '书目格式导入'}</summary>
        {!importText && legacyDraft?.() ? (
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!drafts.read(importKey)) changeImport(legacyDraft());
            }}
          >
            恢复旧导入草稿
          </button>
        ) : null}
        {formats?.length ? (
          <label>
            输入格式
            <select
              aria-label="书目输入格式"
              value={format}
              onChange={(event) => {
                setFormat(event.target.value);
                drafts.write(formatKey, event.target.value);
              }}
            >
              <option value="csljson">{FORMATS.csljson}</option>
              {formats
                .filter((item) => item !== 'csljson')
                .map((item) => (
                  <option key={item} value={item}>
                    {FORMATS[item]}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
        <label>
          {FORMATS[format]} 文本
          <textarea
            className="composer-input"
            rows={8}
            spellCheck={false}
            value={importText}
            aria-label={`${FORMATS[format]} 文本`}
            onChange={(event) => changeImport(event.target.value)}
          />
        </label>
        <label>
          选择本机文件
          <input
            type="file"
            aria-label={`选择 ${FORMATS[format]} 文件`}
            accept={
              formats?.length
                ? 'application/json,.json,.bib,.bibtex,.ris,application/x-bibtex,text/plain'
                : 'application/json,.json'
            }
            onChange={(event) => void selectFile(event.currentTarget)}
          />
        </label>
        <label>
          导入版本标签
          <input
            aria-label="导入版本标签"
            value={importVersion}
            onChange={(event) => setImportVersion(event.target.value)}
          />
        </label>
        <p>上限 256KiB／1000 条；选择文件只读取你选中的书目文本。</p>
        <button
          type="button"
          className="btn"
          disabled={!writable || busy || !importText.trim()}
          onClick={() => void submit(false)}
        >
          导入批次
        </button>
      </details>
    </>
  );
}
