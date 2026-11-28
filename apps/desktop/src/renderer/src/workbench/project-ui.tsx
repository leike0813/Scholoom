import type { KernelClient } from '@scholoom/client';
import {
  type FileViewMode,
  type RenderPdf,
  FileEditor as SharedFileEditor,
} from '@scholoom/editor-ui';
import { type LibraryCitationChannel, LibraryCitationPicker } from '@scholoom/library-ui';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { draftKey } from './drafts';
import { EditorProductActions } from './EditorProductActions';
import { fileDocument } from './file-document';
import { MaterialHistory } from './MaterialChangeView';
import { PdfReader } from './PdfReader';
import { ReadingRecordsPanel } from './ReadingRecordsPanel';
import {
  projectTarget,
  type ReadingRecordAdapter,
  type ResourceTarget,
  resourceKey,
  type WorkbenchResourcePort,
} from './resource-controller';
import type { FileTarget } from './session';

export { ProjectControls } from './ProjectNavigation';

const renderPdf: RenderPdf = (props) => <PdfReader {...props} />;

export function FileEditor({
  directory,
  records,
  ...props
}: {
  client: KernelClient;
  directory: string;
  resourceTarget: ResourceTarget;
  port: WorkbenchResourcePort;
  enabled?: boolean;
  records?: ReadingRecordAdapter | undefined;
  onChanged?: ((target: FileTarget) => void) | undefined;
  revision?: number;
  mode?: FileViewMode;
  onOpenFile?: (target: FileTarget) => void;
  onDirty?: (() => void) | undefined;
  editorViewId?: string | undefined;
  children?: ReactNode;
}) {
  const { client, resourceTarget, enabled = true } = props;
  const project = useMemo(() => projectTarget(resourceTarget), [resourceTarget]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a configuration switch replaces the library channel.
  const channel = useMemo<LibraryCitationChannel>(
    () => ({
      reads: {
        'library.status': (input) => client.call('library.status', input),
        'library.list': (input) => client.call('library.list', input),
        'library.record': (input) => client.call('library.record', input),
      },
      subscribe: (refresh) =>
        client.subscribeChanges((change) => {
          if (change.libraryChanged || change.resync) refresh();
        }),
    }),
    [client, directory],
  );
  const [picker, setPicker] = useState<{
    channel: LibraryCitationChannel;
    finish: (key: string | null) => void;
  }>();
  const chooseCitation = useCallback(
    (signal: AbortSignal) =>
      new Promise<string | null>((resolve) => {
        if (signal.aborted) {
          resolve(null);
          return;
        }
        const abort = () => finish(null);
        const finish = (key: string | null) => {
          signal.removeEventListener('abort', abort);
          setPicker((current) => (current?.finish === finish ? undefined : current));
          resolve(key);
        };
        signal.addEventListener('abort', abort, { once: true });
        setPicker({ channel, finish });
      }),
    [channel],
  );
  const locatorKey = resourceKey(resourceTarget);
  const document = useMemo(
    () =>
      project
        ? fileDocument(
            draftKey(directory, project.projectId, project.fileId ?? project.path, 'file'),
            draftKey(directory, project.projectId, project.path, 'file'),
          )
        : fileDocument(draftKey(directory, locatorKey, 'file')),
    [directory, locatorKey, project],
  );
  const bindFileId = useCallback(
    (fileId: string) => {
      if (project) document.moveTo(draftKey(directory, project.projectId, fileId, 'file'));
    },
    [directory, document, project],
  );
  return (
    <EditorProductActions>
      <SharedFileEditor
        {...props}
        document={document}
        bindFileId={bindFileId}
        chooseCitation={enabled && project ? chooseCitation : undefined}
        renderPdf={renderPdf}
        renderHistory={({ projectFile: ref, canUndo, visible, reload, close }) => {
          return ref ? (
            <MaterialHistory
              key={`${ref.projectId}:${ref.fileId}`}
              client={client}
              projectId={ref.projectId}
              fileId={ref.fileId}
              visible={visible}
              canUndo={canUndo}
              onChanged={reload}
              onClose={close}
            />
          ) : null;
        }}
        renderRecords={
          records
            ? ({ canRead }) => (
                <details>
                  <summary>共同阅读记录</summary>
                  <ReadingRecordsPanel
                    adapter={records}
                    enabled={enabled}
                    materialAvailable={canRead}
                  />
                </details>
              )
            : undefined
        }
      />
      {enabled && picker?.channel === channel ? (
        <LibraryCitationPicker
          channel={channel}
          onChoose={picker.finish}
          onCancel={() => picker.finish(null)}
        />
      ) : null}
    </EditorProductActions>
  );
}
