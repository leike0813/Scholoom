import { type TabLayout, useTabLayout, WorkbenchShell } from '@scholoom/workbench-shell';
import { type ReactNode, useEffect, useState } from 'react';
import '@scholoom/workbench-shell/styles.css';

type Tab = { id: string; title: string };
const layoutFor = (path: string): TabLayout<Tab> => ({
  groups: [{ id: 'writing', tabs: [{ id: path, title: path }], activeId: path }],
  activeGroupId: 'writing',
});

export function FixtureShell({
  path,
  theme,
  flush,
  children,
}: {
  path: string;
  theme: 'light' | 'dark';
  flush(): Promise<void>;
  children: ReactNode;
}) {
  const [layout, setLayout] = useState(() => layoutFor(path));
  useEffect(() => setLayout(layoutFor(path)), [path]);
  const changeLayout = useTabLayout(layout, setLayout, { contextKey: path, beforeLeave: flush });
  return (
    <WorkbenchShell
      theme={theme}
      layout={layout}
      changeLayout={changeLayout}
      views={{
        renderTab: () => children,
        empty: (
          <button type="button" onClick={() => setLayout(layoutFor(path))}>
            重开文稿
          </button>
        ),
      }}
    />
  );
}
