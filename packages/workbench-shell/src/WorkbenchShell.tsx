import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  activateTab,
  canSplitTabGroup,
  closeTab,
  mergeTabGroups,
  splitTabGroup,
  type TabLayout,
  type WorkbenchTab,
} from './layout.js';
import { PaneHandle } from './PaneHandle.js';
import { StatusBar } from './StatusBar.js';
import { StatusBarProvider } from './StatusBarContext.js';
import { TabGroups, type TabLabels, type TabViews } from './TabGroups.js';
import type { ChangeTabLayout } from './useTabLayout.js';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface SidebarControls {
  collapsed: boolean;
  toggle: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  contentId: string;
}

const defaultLabels: TabLabels = {
  group: (position) => `Tab group ${position}`,
  close: (title) => `Close ${title}`,
  split: 'Split right',
  merge: 'Merge into left group',
};

export interface WorkbenchShellProps<T extends WorkbenchTab> {
  layout: TabLayout<T>;
  changeLayout: ChangeTabLayout<T>;
  views: TabViews<T>;
  labels?: Partial<TabLabels>;
  theme?: ThemeMode;
  className?: string;
  keyboardTarget?: HTMLElement;
  onTabNavigation?: () => void;
  left?: { resizeLabel?: string; render: (controls: SidebarControls) => ReactNode };
  right?: { resizeLabel?: string; render: (controls: SidebarControls) => ReactNode };
  dock?: {
    expanded: boolean;
    onExpandedChange: (expanded: boolean) => void;
    resizeLabel?: string;
    trigger?: RefObject<HTMLElement | null>;
    initialFocus?: RefObject<HTMLElement | null>;
    content: ReactNode;
  };
  statusBar?: ReactNode;
  children?: ReactNode;
}

function useSidebar(initialWidth: number) {
  const contentId = useId();
  const [collapsed, setCollapsed] = useState(false);
  const [width, setWidth] = useState(initialWidth);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const previous = useRef(collapsed);
  useLayoutEffect(() => {
    if (previous.current !== collapsed) triggerRef.current?.focus();
    previous.current = collapsed;
  }, [collapsed]);
  return {
    width,
    setWidth,
    controls: {
      collapsed,
      triggerRef,
      contentId,
      toggle: () => setCollapsed((value) => !value),
    },
  };
}

export function WorkbenchShell<T extends WorkbenchTab>({
  layout,
  changeLayout,
  views,
  theme = 'system',
  labels,
  className,
  keyboardTarget,
  onTabNavigation,
  left,
  right,
  dock,
  statusBar,
  children,
}: WorkbenchShellProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ layout: TabLayout<T>; trigger: HTMLElement } | null>(null);
  const leftSidebar = useSidebar(216);
  const rightSidebar = useSidebar(268);
  const [dockHeight, setDockHeight] = useState(144);
  const wasExpanded = useRef(false);
  const expanded = dock?.expanded ?? false;
  const { initialFocus, trigger } = dock ?? {};
  useLayoutEffect(() => {
    if (expanded && !wasExpanded.current) initialFocus?.current?.focus();
    else if (!expanded && wasExpanded.current) trigger?.current?.focus();
    wasExpanded.current = expanded;
  }, [expanded, initialFocus, trigger]);
  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    pendingFocus.current = null;
    const node = root.current;
    if (!node || pending?.layout !== layout) return;
    if (document.activeElement !== pending.trigger && document.activeElement !== document.body)
      return;
    const group = node.querySelector(
      `[data-tab-group="${CSS.escape(layout.activeGroupId ?? '')}"]`,
    );
    (group?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? node).focus();
  }, [layout]);

  const navigate = (
    update: (current: TabLayout<T>) => TabLayout<T>,
    trigger?: HTMLElement | null,
    focus?: HTMLElement | null,
  ) => {
    onTabNavigation?.();
    changeLayout(update, {
      onCommit(next) {
        if (focus && document.activeElement === trigger) {
          focus.focus();
        } else if (trigger && document.activeElement === trigger) {
          pendingFocus.current = { layout: next, trigger };
        }
      },
    });
  };

  const shortcuts = useRef<(event: globalThis.KeyboardEvent | KeyboardEvent<HTMLElement>) => void>(
    () => {},
  );
  useLayoutEffect(() => {
    shortcuts.current = (event) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape' && expanded && dock) {
        event.preventDefault();
        dock.onExpandedChange(false);
      } else if (event.ctrlKey || event.metaKey) {
        if (event.key.toLowerCase() === 'b') {
          const controls = event.altKey
            ? right && rightSidebar.controls
            : left && leftSidebar.controls;
          if (!controls) return;
          event.preventDefault();
          controls.toggle();
        } else if (event.key === '\\' && canSplitTabGroup(layout)) {
          event.preventDefault();
          navigate(splitTabGroup, event.target instanceof HTMLElement ? event.target : null);
        }
      }
    };
  });
  useEffect(() => {
    if (!keyboardTarget) return;
    const receive = (event: globalThis.KeyboardEvent) => {
      if (event.target === keyboardTarget) shortcuts.current(event);
    };
    keyboardTarget.addEventListener('keydown', receive);
    return () => keyboardTarget.removeEventListener('keydown', receive);
  }, [keyboardTarget]);

  return (
    <StatusBarProvider>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: shortcuts are delegated from the instance's focused controls */}
      <div
        ref={root}
        tabIndex={-1}
        className={className ? `shell ${className}` : 'shell'}
        data-workbench-shell=""
        data-theme={theme}
        data-statusbar={statusBar !== false && statusBar !== null}
        style={
          {
            '--pane-left-w': `${leftSidebar.width}px`,
            '--pane-right-w': `${rightSidebar.width}px`,
            '--dock-h': `${dockHeight}px`,
          } as CSSProperties
        }
        onKeyDown={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('[data-workbench-shell]') === event.currentTarget
          )
            shortcuts.current(event);
        }}
      >
        {left ? (
          <div
            id={leftSidebar.controls.contentId}
            className="shell__left"
            data-collapsed={leftSidebar.controls.collapsed}
          >
            {left.render(leftSidebar.controls)}
          </div>
        ) : null}
        {left && !leftSidebar.controls.collapsed ? (
          <PaneHandle
            label={left.resizeLabel ?? 'Resize left sidebar'}
            orientation="vertical"
            className="pane-handle--left"
            varName="--pane-left-w"
            value={leftSidebar.width}
            defaultValue={216}
            min={180}
            max={320}
            sign={1}
            reserve={() =>
              right ? (rightSidebar.controls.collapsed ? 40 : rightSidebar.width) + 410 : 405
            }
            onChange={leftSidebar.setWidth}
          />
        ) : null}
        <div className="center">
          <TabGroups
            layout={layout}
            views={views}
            labels={{ ...defaultLabels, ...labels }}
            onActivate={(groupId, tabId, focus) =>
              navigate(
                (current) => activateTab(current, groupId, tabId),
                focus ? (document.activeElement as HTMLElement | null) : null,
                focus,
              )
            }
            onClose={(groupId, tabId, trigger) =>
              navigate((current) => closeTab(current, groupId, tabId), trigger)
            }
            onSplit={(trigger) => navigate(splitTabGroup, trigger)}
            onMerge={(trigger) => navigate(mergeTabGroups, trigger)}
          />
          {dock && !expanded ? (
            <PaneHandle
              label={dock.resizeLabel ?? 'Resize dock'}
              orientation="horizontal"
              varName="--dock-h"
              value={dockHeight}
              defaultValue={144}
              min={120}
              max={300}
              sign={-1}
              reserve={() => 185}
              onChange={setDockHeight}
            />
          ) : null}
          {dock ? (
            <div className={expanded ? 'shell__dock shell__dock--expanded' : 'shell__dock'}>
              {dock.content}
            </div>
          ) : null}
        </div>
        {right && !rightSidebar.controls.collapsed ? (
          <PaneHandle
            label={right.resizeLabel ?? 'Resize right sidebar'}
            orientation="vertical"
            className="pane-handle--right"
            varName="--pane-right-w"
            value={rightSidebar.width}
            defaultValue={268}
            min={220}
            max={380}
            sign={-1}
            reserve={() =>
              left ? (leftSidebar.controls.collapsed ? 40 : leftSidebar.width) + 410 : 405
            }
            onChange={rightSidebar.setWidth}
          />
        ) : null}
        {right ? (
          <div
            id={rightSidebar.controls.contentId}
            className="shell__right"
            data-collapsed={rightSidebar.controls.collapsed}
          >
            {right.render(rightSidebar.controls)}
          </div>
        ) : null}
        {statusBar === undefined ? <StatusBar /> : statusBar}
        {children}
      </div>
    </StatusBarProvider>
  );
}
