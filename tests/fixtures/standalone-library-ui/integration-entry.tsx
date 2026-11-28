import {
  createEditorDocuments,
  type EditorClient,
  type EditorResourcePort,
  FileEditor,
  type FileViewMode,
} from '@scholoom/editor-ui';
import {
  type LibraryAttachmentTarget,
  type LibraryChannel,
  type LibraryCitationChannel,
  LibraryCitationPicker,
  LibraryView,
} from '@scholoom/library-ui';
import type { BusinessInputs, BusinessOutputs, CallArguments } from '@scholoom/protocol';
import { OperationError } from '@scholoom/protocol/core';
import { sameResourceRef } from '@scholoom/protocol/resources';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { transport } from './host.js';
import '@scholoom/editor-ui/styles.css';
import '@scholoom/library-ui/styles.css';
import './host.css';

async function call<A extends CallArguments<BusinessInputs>>(
  ...args: A
): Promise<BusinessOutputs[A[0]]> {
  return (await transport.call(args[0], args[1])) as BusinessOutputs[A[0]];
}
const subscribe = (listener: () => void) => transport.subscribe(listener);
const client: EditorClient = {
  call,
  getSnapshot: () => ({ phase: 'connected' }),
  subscribe: () => () => {},
  subscribeChanges: () => () => {},
};
const port: EditorResourcePort = {
  describe: (locator) => call('resources.describe', { locator }),
  read: (input) => call('resources.read', input),
  save: (input) => call('resources.save', input),
  document: async () => {
    throw new OperationError('unavailable', '此宿主只查看文本原件。');
  },
  subscribe,
};
const channel = {
  reads: {
    'library.status': (input) => call('library.status', input),
    'library.list': (input) => call('library.list', input),
    'library.get': (input) => call('library.get', input),
    'library.batch': (input) => call('library.batch', input),
    'library.attachments': (input) => call('library.attachments', input),
    'library.readAttachment': (input) => call('library.readAttachment', input),
    'library.record': (input) => call('library.record', input),
  },
  subscribe,
} satisfies LibraryChannel & LibraryCitationChannel;
const documents = createEditorDocuments({
  read: (key) => localStorage.getItem(key) ?? '',
  write: (key, value) => {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    return true;
  },
});
const files = ['main.qmd', 'main.md', 'native.tex', 'native.typ'];

function Original({ target, close }: { target: LibraryAttachmentTarget; close(): void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let generation = 0;
    const load = async () => {
      const request = ++generation;
      setText('');
      setError('');
      try {
        const { ref, basis, capabilities, format, unavailableReason } = await port.describe(
          target.locator,
        );
        if (!sameResourceRef(ref, target.locator) || !capabilities.read || format !== 'text')
          throw new Error(unavailableReason ?? '此宿主无法查看所选原件。');
        const parts: string[] = [];
        let offset = 0;
        for (;;) {
          if (request !== generation) return;
          const result = await port.read({ ref, basis, encoding: 'utf8', offset });
          if (
            result.offset !== offset ||
            result.basis !== basis ||
            !sameResourceRef(result.ref, ref)
          )
            throw new Error('原件已变化，请重新选择。');
          if (result.size > 512 * 1024) throw new Error('原件超过文本查看上限。');
          parts.push(result.data);
          if (result.nextOffset === undefined) break;
          if (result.nextOffset <= offset) throw new Error('原件读取未推进。');
          offset = result.nextOffset;
        }
        if (request !== generation) return;
        const current = await port.describe(ref);
        if (
          current.basis !== basis ||
          !sameResourceRef(current.ref, ref) ||
          !current.capabilities.read
        )
          throw new Error(current.unavailableReason ?? '原件已不可读取。');
        if (request === generation) setText(parts.join(''));
      } catch (reason) {
        if (request === generation)
          setError(reason instanceof Error ? reason.message : '原件无法打开。');
      }
    };
    const release = port.subscribe(() => void load());
    void load();
    return () => {
      generation++;
      release();
    };
  }, [target]);
  return (
    <section aria-label={`原件 ${target.name}`}>
      <button type="button" onClick={close}>
        关闭原件
      </button>
      {error ? (
        <p role="alert">{error}</p>
      ) : text ? (
        <pre>{text}</pre>
      ) : (
        <p role="status">正在读取原件…</p>
      )}
    </section>
  );
}

function App({ projectId }: { projectId: string }) {
  const [path, setPath] = useState('main.qmd');
  const [mode, setMode] = useState<FileViewMode>('source');
  const [attachment, setAttachment] = useState<LibraryAttachmentTarget>();
  const [picker, setPicker] = useState<{ finish(key: string | null): void }>();
  const target = useMemo(
    () => ({ locator: { source: 'project' as const, projectId, path }, name: path }),
    [projectId, path],
  );
  const document = useMemo(() => documents(JSON.stringify([projectId, path])), [projectId, path]);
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
        setPicker({ finish });
      }),
    [],
  );
  return (
    <main className="fixture-shell scholoom-editor-ui">
      <nav className="fixture-tools" aria-label="稿件">
        <output aria-label="宿主传输">{window.scholoomLibraryFixture ? 'electron' : 'http'}</output>
        {files.map((file) => (
          <button
            key={file}
            type="button"
            onClick={() => {
              setMode('source');
              setPath(file);
            }}
          >
            {file}
          </button>
        ))}
        <button type="button" onClick={() => void document.flush().then(() => setMode('source'))}>
          源码
        </button>
        <button type="button" onClick={() => setMode('visual')}>
          可视编辑
        </button>
      </nav>
      <FileEditor
        client={client}
        port={port}
        resourceTarget={target}
        document={document}
        mode={mode}
        chooseCitation={chooseCitation}
      />
      <LibraryView channel={channel} instanceScope={projectId} onOpenAttachment={setAttachment} />
      {attachment ? (
        <Original
          key={JSON.stringify(attachment.locator)}
          target={attachment}
          close={() => setAttachment(undefined)}
        />
      ) : null}
      {picker ? (
        <LibraryCitationPicker
          channel={channel}
          onChoose={picker.finish}
          onCancel={() => picker.finish(null)}
        />
      ) : null}
    </main>
  );
}

const { projectId } = await fetch('/ready', { cache: 'no-store' }).then((response) =>
  response.json(),
);
const root = window.document.getElementById('root');
if (!root || typeof projectId !== 'string') throw new Error('组合宿主连接不可用。');
createRoot(root).render(<App projectId={projectId} />);
