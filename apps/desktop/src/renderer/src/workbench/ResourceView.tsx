import type { KernelClient } from '@scholoom/client';
import type { ResourceDescriptor } from '@scholoom/protocol';
import { useEffect, useMemo, useRef, useState } from 'react';
import { workbenchInstanceId } from './context-drafts';
import { DocumentReader } from './DocumentReader';
import { HtmlRenderView } from './HtmlRenderView';
import { ImageResourceView } from './ImageResourceView';
import { NoteSourcePanel } from './library/NoteSourcePanel';
import { PdfReader } from './PdfReader';
import { FileEditor } from './project-ui';
import { readerKindForName } from './reader-material';
import { ReportView } from './reports/ReportView';
import { reportSavedVersions } from './reports/report-drafts';
import {
  createReadingRecordAdapter,
  createResourcePort,
  type ReadingRecordAdapter,
  type ResourceTarget,
  sameResourceRef,
} from './resource-controller';
import type { FileTarget } from './session';
import type { FileViewMode } from './tab-state';

/** One format dispatch for every workbench resource entrance. */
export function ResourceView({
  client,
  directory,
  target,
  enabled,
  revision,
  mode,
  onDirty,
  viewId,
  onOpenFile,
  onChanged,
  composerKey,
  onOpenResource,
}: {
  client: KernelClient;
  directory: string;
  target: ResourceTarget;
  enabled: boolean;
  revision: number;
  mode: FileViewMode;
  onDirty?: (() => void) | undefined;
  viewId?: string | undefined;
  onOpenFile: (target: FileTarget) => void;
  onChanged: (target: FileTarget) => void;
  composerKey?: string | undefined;
  onOpenResource?: ((target: ResourceTarget) => void) | undefined;
}) {
  const port = useMemo(() => createResourcePort(client), [client]);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => () => port.cancelPending(), [port]);
  const initialReaderKind =
    target.locator.source === 'render'
      ? 'pdf'
      : readerKindForName(target.originalName ?? target.name);
  const [loaded, setLoaded] = useState<{
    resource: ResourceDescriptor;
    records?: ReadingRecordAdapter;
  }>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const readerKind =
    target.locator.source === 'library'
      ? loaded && ['pdf', 'epub', 'html', 'image'].includes(loaded.resource.format)
        ? (loaded.resource.format as 'pdf' | 'epub' | 'html' | 'image')
        : undefined
      : initialReaderKind;
  const [reportSource, setReportSource] = useState(false);
  useEffect(() => {
    if (loaded || !enabled || (!initialReaderKind && target.locator.source !== 'library')) return;
    return port.subscribe(() => setAttempt((value) => value + 1));
  }, [loaded, enabled, initialReaderKind, target.locator.source, port]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 权限通知重试尚未成功打开的资源。
  useEffect(() => {
    if (!enabled || (!initialReaderKind && target.locator.source !== 'library')) return;
    let active = true;
    setLoaded(undefined);
    setError('');
    void (async () => {
      const resource = await port.describe(target.locator);
      if (
        target.locator.source === 'render' &&
        (!['pdf', 'html'].includes(resource.format) ||
          !sameResourceRef(resource.ref, target.locator))
      )
        throw new Error('排版产物身份或格式不匹配。');
      const ref = resource.ref;
      const records =
        ref.source === 'library'
          ? createReadingRecordAdapter(
              client,
              await client.call('library.attachment', { attachmentId: ref.attachmentId }),
            )
          : undefined;
      if (active) {
        setLoaded({ resource, ...(records ? { records } : {}) });
        if (
          ref.source === 'project' &&
          target.locator.source === 'project' &&
          !target.locator.fileId
        )
          changed.current({
            projectId: ref.projectId,
            fileId: ref.fileId,
            path: target.locator.path ?? resource.path ?? target.name,
          });
      }
    })().catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : '资源打开失败。');
    });
    return () => {
      active = false;
    };
  }, [client, port, target, enabled, initialReaderKind, attempt]);
  if (target.locator.source === 'library' && !loaded)
    return error ? <p role="alert">{error}</p> : <p role="status">正在打开资源…</p>;
  if (!readerKind)
    return (
      <FileEditor
        client={client}
        directory={directory}
        resourceTarget={target}
        port={port}
        enabled={enabled}
        records={loaded?.records}
        revision={revision}
        mode={mode}
        editorViewId={viewId}
        onDirty={onDirty}
        onOpenFile={onOpenFile}
        onChanged={onChanged}
      >
        {target.locator.source === 'note' && onOpenResource ? (
          <details>
            <summary>阅读批注来源</summary>
            <NoteSourcePanel
              client={client}
              noteRef={target.locator}
              enabled={enabled}
              onOpenResource={onOpenResource}
            />
          </details>
        ) : null}
      </FileEditor>
    );
  if (error) return <p role="alert">{error}</p>;
  if (!loaded) return <p role="status">{enabled ? '正在打开资源…' : '需连接内核。'}</p>;
  let savedReport = false;
  if (loaded.resource.ref.source === 'project') {
    try {
      savedReport =
        reportSavedVersions({
          configurationId: directory,
          windowId: workbenchInstanceId(),
          ref: loaded.resource.ref,
        }).length > 0;
    } catch {
      savedReport = true;
    }
  }
  if (loaded.resource.report || savedReport)
    return (
      <section className="render-pane">
        <div className="file-toolbar">
          <button type="button" className="btn" onClick={() => setReportSource((value) => !value)}>
            {reportSource ? '返回报告' : '查看源码'}
          </button>
        </div>
        {reportSource ? (
          <FileEditor
            client={client}
            directory={directory}
            resourceTarget={target}
            port={port}
            enabled={enabled}
            revision={revision}
            mode="source"
            editorViewId={viewId}
            onDirty={onDirty}
            onOpenFile={onOpenFile}
            onChanged={onChanged}
          />
        ) : (
          <ReportView
            client={client}
            directory={directory}
            resource={loaded.resource}
            enabled={enabled}
            composerKey={composerKey}
            onDirty={onDirty}
          />
        )}
      </section>
    );
  if (loaded.resource.ref.source === 'render' && loaded.resource.format === 'html')
    return (
      <HtmlRenderView
        client={client}
        resource={loaded.resource}
        port={port}
        enabled={enabled}
        viewId={viewId}
      />
    );
  return readerKind === 'image' ? (
    <ImageResourceView
      resource={loaded.resource}
      formatName={loaded.records?.attachment.originalName ?? loaded.resource.name}
      port={port}
      enabled={enabled}
      viewId={viewId}
    />
  ) : readerKind === 'pdf' ? (
    <PdfReader
      resource={loaded.resource}
      port={port}
      records={loaded.records}
      enabled={enabled}
      viewId={viewId}
    />
  ) : (
    <DocumentReader
      resource={loaded.resource}
      port={port}
      records={loaded.records}
      enabled={enabled}
      viewId={viewId}
    />
  );
}
