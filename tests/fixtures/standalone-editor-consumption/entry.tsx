import {
  createEditorDocuments,
  type EditorClient,
  type EditorResourcePort,
  FileEditor,
  type FileViewMode,
} from '@scholoom/editor-ui';
import { type ReportClient, ReportView } from '@scholoom/editor-ui/reports';
import type {
  BusinessInputs,
  BusinessOutputs,
  CallArguments,
  ResourceDescriptor,
  WorkbenchChange,
} from '@scholoom/protocol';
import { type ErrorInfo, OperationError } from '@scholoom/protocol/core';
import { sameResourceRef } from '@scholoom/protocol/resources';
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FixtureShell } from './fixture-shell.js';
import '@scholoom/editor-ui/styles.css';

const connectionResponse = await fetch('/connection', { cache: 'no-store' });
if (!connectionResponse.ok) throw new Error('Could not read the fixture connection.');
const connectionStatus = (await connectionResponse.json()) as {
  dataDirectory: string;
  instanceId: string;
};
const scope = connectionStatus.dataDirectory;
const draftStorage = {
  key: (...parts: readonly string[]) => JSON.stringify(parts),
  read: (key: string) => localStorage.getItem(key) ?? '',
  write(key: string, value: string) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  },
  subscribe(key: string, listener: () => void) {
    const handle = (event: StorageEvent) => {
      if (event.key === key) listener();
    };
    window.addEventListener('storage', handle);
    return () => window.removeEventListener('storage', handle);
  },
};
const documents = createEditorDocuments(draftStorage);
const subscribers = new Set<(change: WorkbenchChange) => void>();
let fileRevision = 0;
const publish = () => {
  const change = { projectId: scope, filePaths: [''], resync: false, revision: ++fileRevision };
  for (const listener of subscribers) listener(change);
};
async function call<A extends CallArguments<BusinessInputs>>(
  ...args: A
): Promise<BusinessOutputs[A[0]]> {
  const response = await fetch('/operation', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const value = (await response.json()) as { result: BusinessOutputs[A[0]] } | { error: ErrorInfo };
  if ('error' in value) throw new OperationError(value.error.code, value.error.message);
  return value.result;
}
const client: EditorClient & ReportClient = {
  call,
  getSnapshot: () => ({ phase: 'connected', status: connectionStatus }),
  subscribe: () => () => {},
  subscribeChanges(listener) {
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  },
};
const port: EditorResourcePort = {
  describe: (locator) => call('resources.describe', { locator }),
  read: (input) => call('resources.read', input),
  save: async (input) => {
    const saved = await call('resources.save', input);
    publish();
    return saved;
  },
  document: async () => {
    throw new OperationError('unavailable', '此宿主只提供文稿资源。');
  },
  subscribe: (listener) => client.subscribeChanges(listener),
};
const files = ['main.qmd', 'native.tex', 'native.typ', 'main.md', 'report.html', 'plain.html'];
function App() {
  const [path, setPath] = useState('main.qmd');
  const [mode, setMode] = useState<FileViewMode>('source');
  const [split, setSplit] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [resource, setResource] = useState<ResourceDescriptor>();
  const [staticText, setStaticText] = useState('');
  const [error, setError] = useState('');
  const [revision, bump] = useState(0);
  const target = useMemo(
    () => ({ name: path, locator: { source: 'project' as const, projectId: scope, path } }),
    [path],
  );
  const document = useMemo(() => documents(draftStorage.key(scope, path)), [path]);
  const isHtml = path.endsWith('.html');
  useEffect(() => {
    if (!isHtml) return;
    let current = true;
    const load = async () => {
      try {
        const value = await port.describe(target.locator);
        if (current)
          setResource((previous) =>
            previous?.report && value.report && sameResourceRef(previous.ref, value.ref)
              ? previous
              : value,
          );
        if (!value.report) {
          const result = await port.read({ ref: value.ref, basis: value.basis, encoding: 'utf8' });
          if (current) setStaticText(result.data);
        }
      } catch (cause) {
        if (current) setError(String(cause));
      }
    };
    void load();
    return () => {
      current = false;
    };
  }, [isHtml, target, revision]);
  const switchMode = async (next: FileViewMode) => {
    await document.flush();
    setMode(next);
  };
  return (
    <main
      className="scholoom-editor-ui"
      data-theme={theme}
      style={{ display: 'flex', flexDirection: 'column' }}
    >
      <nav aria-label="写作工作区">
        <label>
          文稿{' '}
          <select
            value={path}
            onChange={async (event) => {
              const next = event.target.value;
              await document.flush();
              setResource(undefined);
              setStaticText('');
              setError('');
              setPath(next);
              setMode('source');
            }}
          >
            {files.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void switchMode('source')}>
          源码
        </button>
        <button type="button" onClick={() => void switchMode('visual')}>
          可视编辑
        </button>
        <button type="button" onClick={() => void switchMode('preview')}>
          草稿预览
        </button>
        <button type="button" onClick={() => void switchMode('split-render')}>
          完整排版
        </button>
        <button type="button" onClick={() => setSplit((value) => !value)}>
          并排预览
        </button>
        <button
          type="button"
          onClick={() => setTheme((value) => (value === 'light' ? 'dark' : 'light'))}
        >
          切换主题
        </button>
        <button
          type="button"
          onClick={() => {
            bump((value) => value + 1);
            publish();
          }}
        >
          刷新资源
        </button>
      </nav>
      {error ? <p role="alert">{error}</p> : null}
      <div style={{ flex: 1, minHeight: 0 }}>
        <FixtureShell path={path} theme={theme} flush={document.flush}>
          {isHtml && resource?.report && mode !== 'source' ? (
            <ReportView
              client={client}
              resource={resource}
              directory={connectionStatus.dataDirectory}
              windowId="writer"
              enabled
              storage={draftStorage}
            />
          ) : isHtml && !resource?.report ? (
            staticText ? (
              <iframe title="静态 HTML" sandbox="" srcDoc={staticText} />
            ) : null
          ) : (
            <div
              className={split ? 'manuscript-split' : undefined}
              style={{ height: '100%', minHeight: 0 }}
            >
              <FileEditor
                key={document.identity}
                client={client}
                document={document}
                editorViewId="primary"
                resourceTarget={target}
                port={port}
                revision={revision}
                mode={mode}
              />
              {split ? (
                <FileEditor
                  client={client}
                  document={document}
                  editorViewId="secondary"
                  resourceTarget={target}
                  port={port}
                  revision={revision}
                  mode="preview"
                />
              ) : null}
            </div>
          )}
        </FixtureShell>
      </div>
    </main>
  );
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing editor fixture root.');
createRoot(root).render(<App />);
