import {
  openTab,
  type SidebarControls,
  type TabLayout,
  useStatusBarItem,
  useTabLayout,
  WorkbenchShell,
} from '@scholoom/workbench-shell';
import { useRef, useState } from 'react';

interface FixtureDocument {
  id: string;
  title: string;
  body: string;
}

interface ShellTab {
  id: string;
  title: string;
  docId: string;
  view: 'edit' | 'preview';
}

type Gate = 'allow' | 'reject' | 'wait';

const emptyLayout: TabLayout<ShellTab> = { groups: [], activeGroupId: null };

function tabFor(doc: FixtureDocument, view: ShellTab['view']): ShellTab {
  return {
    id: `${view}:${doc.id}`,
    title: `${doc.title} ${view === 'edit' ? '编辑' : '预览'}`,
    docId: doc.id,
    view,
  };
}

function layoutFor(docs: readonly FixtureDocument[]): TabLayout<ShellTab> {
  const tabs = docs.map((doc) => tabFor(doc, 'edit'));
  return tabs.length
    ? { groups: [{ id: 'a', tabs, activeId: tabs[0]?.id ?? null }], activeGroupId: 'a' }
    : emptyLayout;
}

function StatusContribution({ onActivate }: { onActivate: () => void }) {
  useStatusBarItem('fixture-host', { id: 'sync', text: '待同步', alignment: 'right' }, onActivate);
  return null;
}

export function ShellHost({
  label,
  theme,
  documents,
  startContext,
  startTabs = {},
  gateControls = false,
}: {
  label: string;
  theme: 'light' | 'dark';
  documents: Record<string, Record<string, FixtureDocument>>;
  startContext: string;
  startTabs?: Record<string, readonly FixtureDocument[]>;
  gateControls?: boolean;
}) {
  const [store, setStore] = useState<Record<string, FixtureDocument>>(() =>
    Object.fromEntries(
      Object.values(documents).flatMap((set) =>
        Object.values(set).map((doc) => [doc.id, { ...doc }]),
      ),
    ),
  );
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [layouts, setLayouts] = useState<Record<string, TabLayout<ShellTab>>>(() =>
    Object.fromEntries(
      Object.keys(documents).map((context) => [context, layoutFor(startTabs[context] ?? [])]),
    ),
  );
  const [context, setContext] = useState(startContext);
  const [gate, setGate] = useState<Gate>('allow');
  const [error, setError] = useState('');
  const [activations, setActivations] = useState(0);
  const draftsRef = useRef(drafts);
  const gateRef = useRef(gate);
  const waiters = useRef<(() => void)[]>([]);
  gateRef.current = gate;

  const docs = documents[context] ?? {};
  const currentDocId = Object.keys(docs)[0];
  const layout = layouts[context] ?? emptyLayout;

  const beforeLeave = async (tab: ShellTab) => {
    if (gateRef.current === 'reject') {
      setError('宿主拒绝离开：草稿同步失败');
      throw new Error('The host rejected the draft sync.');
    }
    if (gateRef.current === 'wait') {
      await new Promise<void>((resolve) => {
        waiters.current.push(resolve);
      });
    }
    // The host owns the draft; leaving a view keeps its text with the document.
    const text = draftsRef.current[tab.docId] ?? store[tab.docId]?.body ?? '';
    draftsRef.current = { ...draftsRef.current, [tab.docId]: text };
    setDrafts(draftsRef.current);
  };

  const changeLayout = useTabLayout(
    layout,
    (next) => {
      setLayouts((current) => ({ ...current, [context]: next }));
    },
    { contextKey: context, beforeLeave },
  );

  const editDraft = (docId: string, text: string) => {
    draftsRef.current = { ...draftsRef.current, [docId]: text };
    setDrafts(draftsRef.current);
  };

  const save = (doc: FixtureDocument) => {
    const body = draftsRef.current[doc.id] ?? doc.body;
    setStore((current) => ({ ...current, [doc.id]: { ...doc, body } }));
    const next = { ...draftsRef.current };
    delete next[doc.id];
    draftsRef.current = next;
    setDrafts(next);
  };

  const open = (view: ShellTab['view']) => {
    const doc = store[currentDocId];
    if (!doc) return;
    changeLayout((current) => openTab(current, tabFor(doc, view)));
  };

  const release = () => {
    for (const resolve of waiters.current.splice(0)) resolve();
  };

  const renderTab = (tab: ShellTab) => {
    const doc = store[tab.docId];
    if (!doc) return null;
    if (tab.view === 'preview') {
      return (
        <article className="preview" aria-label={`预览 ${doc.title}`}>
          {drafts[doc.id] ?? doc.body}
        </article>
      );
    }
    return (
      <div className="editor">
        <label className="editor-label">
          草稿
          <textarea
            aria-label={`编辑 ${doc.title}`}
            value={drafts[doc.id] ?? doc.body}
            onChange={(event) => editDraft(doc.id, event.target.value)}
          />
        </label>
        <div className="editor-actions">
          <button type="button" onClick={() => save(doc)}>
            保存 {doc.title}
          </button>
          <span>
            已保存：<output aria-label={`已保存 ${doc.title}`}>{doc.body}</output>
          </span>
        </div>
      </div>
    );
  };

  const sidebar = ({ collapsed, toggle, triggerRef }: SidebarControls) => (
    <nav className="sidebar" aria-label={`${label} 导航`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label="侧栏"
        aria-expanded={!collapsed}
        onClick={toggle}
      >
        侧栏
      </button>
      {collapsed ? null : (
        <div className="sidebar-body">
          <p>
            当前上下文：<output aria-label="当前上下文">{context}</output>
          </p>
          {gateControls ? (
            <>
              <button type="button" onClick={() => open('edit')}>
                打开文稿
              </button>
              <button type="button" onClick={() => open('preview')}>
                打开预览
              </button>
              <label>
                离开闸门
                <select
                  aria-label="离开闸门"
                  value={gate}
                  onChange={(event) => {
                    setGate(event.target.value as Gate);
                    setError('');
                  }}
                >
                  <option value="allow">允许</option>
                  <option value="reject">拒绝</option>
                  <option value="wait">等待</option>
                </select>
              </label>
              <button type="button" onClick={release}>
                放行离开
              </button>
              <button
                type="button"
                onClick={() => setContext(context === 'main' ? 'other' : 'main')}
              >
                切换上下文
              </button>
            </>
          ) : null}
        </div>
      )}
    </nav>
  );

  return (
    <section className="instance" aria-label={`实例 ${label}`}>
      <header className="instance-header">
        <strong>
          {label} · {theme === 'light' ? '浅色' : '深色'}
        </strong>
        <span>
          状态激活：<output aria-label="状态激活记录">{activations}</output>
        </span>
        {error ? <span role="alert">{error}</span> : null}
      </header>
      <div className="instance-shell">
        <WorkbenchShell
          layout={layout}
          changeLayout={changeLayout}
          views={{ renderTab, empty: <p>还没有打开的文稿</p> }}
          theme={theme}
          left={{ render: sidebar }}
        >
          <StatusContribution onActivate={() => setActivations((value) => value + 1)} />
        </WorkbenchShell>
      </div>
    </section>
  );
}

const instanceADocuments = {
  main: { 'a-main': { id: 'a-main', title: '文稿 A', body: '主上下文正文。' } },
  other: { 'a-other': { id: 'a-other', title: '文稿 A', body: '另一上下文正文。' } },
};

const instanceBDocuments = {
  main: { 'b-doc': { id: 'b-doc', title: '文稿 A', body: '实例 B 正文。' } },
};

export function App() {
  const [mounted, setMounted] = useState(true);
  return (
    <div className="page">
      <header className="page-header">
        <input aria-label="壳外输入" />
        <button type="button" onClick={() => setMounted(!mounted)}>
          {mounted ? '卸载实例 A' : '挂载实例 A'}
        </button>
      </header>
      <div className="instances">
        {mounted ? (
          <ShellHost
            label="A"
            theme="light"
            documents={instanceADocuments}
            startContext="main"
            startTabs={{ other: [instanceADocuments.other['a-other']] }}
            gateControls
          />
        ) : null}
        <ShellHost
          label="B"
          theme="dark"
          documents={instanceBDocuments}
          startContext="main"
          startTabs={{ main: [instanceBDocuments.main['b-doc']] }}
        />
      </div>
    </div>
  );
}
