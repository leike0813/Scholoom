import { useCallback, useLayoutEffect, useRef } from 'react';
import { activeTab, type TabLayout, type WorkbenchTab } from './layout.js';

export type ChangeTabLayout<T extends WorkbenchTab> = (
  update: (current: TabLayout<T>) => TabLayout<T>,
  options?: {
    isCurrent?: () => boolean;
    leaveActiveIn?: string;
    onCommit?: (next: TabLayout<T>) => void;
  },
) => void;

interface Options<T extends WorkbenchTab> {
  contextKey?: string;
  beforeLeave?: ((tab: T) => void | Promise<void>) | undefined;
}

export function useTabLayout<T extends WorkbenchTab>(
  layout: TabLayout<T>,
  onChange: (next: TabLayout<T>) => void,
  { contextKey, beforeLeave }: Options<T> = {},
): ChangeTabLayout<T> {
  const current = useRef({ layout, contextKey, beforeLeave, onChange });
  const intent = useRef(0);

  useLayoutEffect(() => {
    if (current.current.contextKey !== contextKey || current.current.layout !== layout)
      intent.current++;
    current.current = { layout, contextKey, beforeLeave, onChange };
  }, [layout, contextKey, beforeLeave, onChange]);
  useLayoutEffect(
    () => () => {
      intent.current++;
    },
    [],
  );

  return useCallback((update, options) => {
    const id = ++intent.current;
    const source = current.current;
    if (options?.isCurrent?.() === false) return;
    const next = update(source.layout);
    if (next === source.layout) return;

    const isCurrent = () => {
      const latest = current.current;
      return (
        id === intent.current &&
        latest.contextKey === source.contextKey &&
        latest.layout === source.layout &&
        options?.isCurrent?.() !== false
      );
    };
    const commit = () => {
      if (!isCurrent()) return;
      const latest = current.current;
      // Multiple actions can run before React commits the host's next render.
      current.current = { ...latest, layout: next };
      latest.onChange(next);
      options?.onCommit?.(next);
    };
    const beforeLeave = source.beforeLeave;
    const leaving = beforeLeave
      ? source.layout.groups.flatMap((group) => {
          const tab = activeTab(group);
          const nextGroup = next.groups.find(({ id }) => id === group.id);
          return tab && (tab.id !== activeTab(nextGroup)?.id || group.id === options?.leaveActiveIn)
            ? [tab]
            : [];
        })
      : [];
    if (!beforeLeave || !leaving.length) {
      commit();
      return;
    }
    // A moved view also unmounts. Host callbacks may flush two views of the same draft.
    void (async () => {
      for (const tab of leaving) {
        if (!isCurrent()) return;
        await beforeLeave(tab);
      }
    })().then(commit, () => {});
  }, []);
}
