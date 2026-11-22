import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from '@assistant-ui/react';
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ContextContributionProvider } from './context-contributions';
import { readDraft, subscribeDraft, writeDraft } from './drafts';
import { projectTarget, resourceKey } from './resource-controller';
import { StatusBarProvider } from './StatusBarContext';
import type { WorkbenchSession } from './session';
import { ActivityPane, ActivityRail, type ThemeMode } from './shell/ActivityPane';
import { AgentDock } from './shell/AgentDock';
import { AgentOverlay } from './shell/AgentOverlay';
import { AuxiliaryPane, AuxiliaryRail, type AuxiliaryTabId } from './shell/AuxiliaryPane';
import { DelegationContext } from './shell/DelegationCall';
import { PaneHandle } from './shell/PaneHandle';
import { StatusBar } from './shell/StatusBar';
import { type TabGroupState, TabGroups, type TabItem } from './shell/TabGroups';
import {
  isMarkdownPath,
  normalizeFileViewMode,
  normalizeLegacyTab,
  openResourceTab,
  resourceTabKind,
} from './tab-state';
import './library/library.css';
import { supportsManuscriptRendering, type TaskRef } from '@scholoom/protocol';
import type { ResourceTarget } from './resource-controller';
import { TaskList } from './tasks/TaskList';
import { TaskPanel } from './tasks/TaskPanel';

const THEME_ORDER: readonly ThemeMode[] = ['system', 'light', 'dark'];
const isGlobalTab = (tab: TabItem) =>
  tab.resource?.locator.source === 'library' ||
  tab.resource?.locator.source === 'note' ||
  tab.resource?.locator.source === 'analysis' ||
  tab.kind === 'library' ||
  tab.kind === 'settings';

function ComposerDraft({
  storageKey,
  runtime,
}: {
  storageKey: string | undefined;
  runtime: ReturnType<typeof useExternalStoreRuntime>;
}) {
  useLayoutEffect(() => {
    if (!storageKey) return;
    void runtime.thread.composer.reset();
    runtime.thread.composer.setText(readDraft(storageKey));
    const unsubscribeStore = subscribeDraft(storageKey, () =>
      runtime.thread.composer.setText(readDraft(storageKey)),
    );
    const unsubscribeComposer = runtime.thread.composer.subscribe(() =>
      writeDraft(storageKey, runtime.thread.composer.getState().text),
    );
    return () => {
      unsubscribeStore();
      unsubscribeComposer();
    };
  }, [runtime, storageKey]);
  return null;
}

export function Workbench({ session }: { session: WorkbenchSession }) {
  return (
    <StatusBarProvider>
      <WorkbenchContent session={session} />
    </StatusBarProvider>
  );
}

function WorkbenchContent({ session }: { session: WorkbenchSession }) {
  const runtime = useExternalStoreRuntime(session.adapter);

  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [auxiliaryTab, setAuxiliaryTab] = useState<AuxiliaryTabId>('files');
  const [agentExpanded, setAgentExpanded] = useState(false);
  // 三区可调尺寸（默认值见 docs/ui-design/README.md 三区骨架一节），不持久化。
  const [leftWidth, setLeftWidth] = useState(260);
  const [rightWidth, setRightWidth] = useState(300);
  const [dockHeight, setDockHeight] = useState(180);
  const leftRef = useRef(leftWidth);
  leftRef.current = leftWidth;
  const rightRef = useRef(rightWidth);
  rightRef.current = rightWidth;
  const [theme, setTheme] = useState<ThemeMode>('system');
  const [taskError, setTaskError] = useState('');
  const taskNavigation = useRef(0);
  const [groups, setGroups] = useState<readonly TabGroupState[]>(
    session.initialTabs?.length
      ? [
          {
            id: 'a',
            tabs: session.initialTabs.flatMap((tab) => {
              const normalized = normalizeLegacyTab(tab);
              return normalized ? [normalized] : [];
            }),
            activeId: session.initialTabs[0]?.id ?? null,
          },
        ]
      : [],
  );
  const [activeGroupId, setActiveGroupId] = useState<string | null>(
    session.initialTabs?.length ? 'a' : null,
  );
  const projectGroups = useRef(new Map<string, readonly TabGroupState[]>());
  const projectActiveGroups = useRef(new Map<string, string | null>());
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const activeGroupRef = useRef(activeGroupId);
  activeGroupRef.current = activeGroupId;
  const isResourceDirtyRef = useRef(session.isResourceDirty);
  isResourceDirtyRef.current = session.isResourceDirty;
  const currentProject = useRef(session.projectId ?? 'sample');
  useLayoutEffect(() => {
    const next = session.projectId ?? 'sample';
    if (next === currentProject.current) return;
    taskNavigation.current++;
    // 共同材料独立于项目会话；只把项目自己的tab存入项目布局。
    projectGroups.current.set(
      currentProject.current,
      groups.flatMap((group) => {
        const tabs = group.tabs.filter((tab) => !isGlobalTab(tab));
        return tabs.length
          ? [
              {
                ...group,
                tabs,
                activeId: tabs.some((tab) => tab.id === group.activeId)
                  ? group.activeId
                  : (tabs[0]?.id ?? null),
              },
            ]
          : [];
      }),
    );
    projectActiveGroups.current.set(currentProject.current, activeGroupId);
    currentProject.current = next;
    const restored = [...(projectGroups.current.get(next) ?? [])];
    for (const group of groups) {
      const tabs = group.tabs.filter(isGlobalTab);
      if (!tabs.length) continue;
      const index = restored.findIndex((target) => target.id === group.id);
      const target = restored[index];
      const activeId =
        target?.activeId ??
        (tabs.some((tab) => tab.id === group.activeId) ? group.activeId : (tabs[0]?.id ?? null));
      const combined = { ...group, tabs: [...(target?.tabs ?? []), ...tabs], activeId };
      if (index >= 0) restored[index] = combined;
      else restored.push(combined);
    }
    setGroups(restored);
    groupsRef.current = restored;
    const restoredActive = projectActiveGroups.current.get(next);
    const nextActiveGroup = restored.some((group) => group.id === restoredActive)
      ? (restoredActive ?? null)
      : (restored[0]?.id ?? null);
    setActiveGroupId(nextActiveGroup);
    activeGroupRef.current = nextActiveGroup;
  }, [session.projectId, groups, activeGroupId]);

  const resolveFiles = useRef(session.resolveFiles);
  resolveFiles.current = session.resolveFiles;
  const fileIds = JSON.stringify([
    ...new Set(
      groups.flatMap((group) =>
        group.tabs.flatMap((tab) =>
          tab.resource?.locator.source === 'project' && tab.resource.locator.fileId
            ? [tab.resource.locator.fileId]
            : [],
        ),
      ),
    ),
  ]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 项目和文件修订触发当前位置查询，解析函数经 ref 保持稳定。
  useEffect(() => {
    const resolve = resolveFiles.current;
    const ids = JSON.parse(fileIds) as string[];
    if (!resolve || !ids.length) return;
    let active = true;
    void (async () => {
      const locations = [];
      for (let offset = 0; offset < ids.length; offset += 100)
        locations.push(...(await resolve(ids.slice(offset, offset + 100))));
      if (!active) return;
      const paths = new Map(
        locations
          .filter((location) => location.state === 'present')
          .map((location) => [location.fileId, location.path]),
      );
      setGroups((current) =>
        current.map((group) => ({
          ...group,
          tabs: group.tabs.map((tab) => {
            const locator = tab.resource?.locator;
            const path =
              locator?.source === 'project' && locator.fileId
                ? paths.get(locator.fileId)
                : undefined;
            return path && tab.resource && locator?.source === 'project' && path !== locator.path
              ? {
                  ...tab,
                  title: `${path.split('/').at(-1)}${tab.kind === 'preview' ? ' · 预览' : ''}`,
                  resource: {
                    ...tab.resource,
                    name: path.split('/').at(-1) ?? path,
                    locator: { ...locator, path },
                  },
                }
              : tab;
          }),
        })),
      );
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, [fileIds, session.fileRevision, session.projectId]);

  const overlayRef = useRef<HTMLDivElement>(null);
  const wasExpandedRef = useRef(false);

  const reset = useCallback(() => {
    session.reset?.();
    runtime.thread.composer.setText('');
  }, [session, runtime]);

  useEffect(() => {
    if (theme === 'system') {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
  }, [theme]);

  useEffect(() => {
    if (agentExpanded) {
      overlayRef.current?.querySelector('textarea')?.focus();
    } else if (wasExpandedRef.current) {
      document.getElementById('dock-transcript')?.focus();
    }
    wasExpandedRef.current = agentExpanded;
  }, [agentExpanded]);

  const flushResourceRef = useRef(session.flushResource);
  flushResourceRef.current = session.flushResource;
  const flushGroup = useCallback((groupIndex: number, apply: () => void) => {
    const group = groupsRef.current[groupIndex];
    const target = group?.tabs.find((tab) => tab.id === group.activeId)?.resource;
    if (target && flushResourceRef.current)
      void flushResourceRef.current(target).then(apply, () => {});
    else apply();
  }, []);

  const activateTab = useCallback(
    (groupIndex: number, tabId: string) => {
      taskNavigation.current++;
      flushGroup(groupIndex, () => {
        setActiveGroupId(groups[groupIndex]?.id ?? null);
        setGroups((current) =>
          current.map((group, index) =>
            index === groupIndex ? { ...group, activeId: tabId } : group,
          ),
        );
      });
    },
    [groups, flushGroup],
  );

  const pinTab = useCallback((groupIndex: number, tabId: string) => {
    setGroups((current) =>
      current.map((group, index) =>
        index === groupIndex
          ? {
              ...group,
              tabs: group.tabs.map((tab) =>
                tab.id === tabId ? { ...tab, transient: false } : tab,
              ),
            }
          : group,
      ),
    );
  }, []);

  const closeTab = useCallback(
    (groupIndex: number, tabId: string) => {
      taskNavigation.current++;
      flushGroup(groupIndex, () => {
        const group = groups[groupIndex];
        if (group?.activeId === tabId && group.tabs.length === 1) {
          setActiveGroupId(groups.find((item) => item.id !== group.id)?.id ?? null);
        }
        setGroups((current) => {
          const next = current.map((group, index) => {
            if (index !== groupIndex) return group;
            const tabs = group.tabs.filter((tab) => tab.id !== tabId);
            const activeId = group.activeId === tabId ? (tabs[0]?.id ?? null) : group.activeId;
            return { id: group.id, tabs, activeId };
          });
          return next.filter((group) => group.tabs.length > 0);
        });
      });
    },
    [groups, flushGroup],
  );

  const splitGroup = useCallback(
    (groupIndex: number) => {
      taskNavigation.current++;
      flushGroup(groupIndex, () => {
        const candidate = groups[groupIndex];
        if (groups.length < 2 && candidate?.activeId && candidate.tabs.length >= 2) {
          setActiveGroupId(candidate.id === 'a' ? 'b' : 'a');
        }
        setGroups((current) => {
          if (current.length >= 2) return current;
          const group = current[groupIndex];
          if (group === undefined || group.activeId === null || group.tabs.length < 2)
            return current;
          const active = group.tabs.find((tab) => tab.id === group.activeId);
          if (active === undefined) return current;
          const rest = group.tabs.filter((tab) => tab.id !== active.id);
          const next: TabGroupState[] = [];
          if (rest.length > 0)
            next.push({ id: group.id, tabs: rest, activeId: rest[0]?.id ?? null });
          next.push({
            id: group.id === 'a' ? 'b' : 'a',
            tabs: [active.transient ? { ...active, transient: false } : active],
            activeId: active.id,
          });
          return next;
        });
      });
    },
    [groups, flushGroup],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && agentExpanded) {
        setAgentExpanded(false);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        if (event.altKey) setRightCollapsed((value) => !value);
        else setLeftCollapsed((value) => !value);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '\\') {
        event.preventDefault();
        splitGroup(0);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [agentExpanded, splitGroup]);

  const activeSession = session.sessions?.find((item) => item.id === session.activeSessionId);
  const taskCreation = session.taskCreation;
  const activeGroup = groups.find((group) => group.id === activeGroupId);
  const activeResource = activeGroup?.tabs.find((tab) => tab.id === activeGroup.activeId)?.resource;
  const activeFile = activeResource ? projectTarget(activeResource) : undefined;
  /** 用现有 tab 逻辑打开内容：收起 overlay，不切换会话。 */
  const openTab = (tab: TabItem, isCurrent?: () => boolean) => {
    if (!isCurrent) taskNavigation.current++;
    flushGroup(
      groups.findIndex((group) => group.id === activeGroupId),
      () => {
        if (isCurrent && !isCurrent()) return;
        setAgentExpanded(false);
        const targetGroupId =
          (tab.kind === 'library'
            ? groups.find((group) => group.tabs.some((item) => item.kind === 'library'))?.id
            : undefined) ??
          groups.find((group) => group.id === activeGroupId)?.id ??
          groups[0]?.id ??
          'a';
        setGroups((current) =>
          current.length
            ? current.map((group) =>
                group.id === targetGroupId
                  ? {
                      ...group,
                      tabs: [...group.tabs.filter((item) => item.id !== tab.id), tab],
                      activeId: tab.id,
                    }
                  : group,
              )
            : [{ id: 'a', tabs: [tab], activeId: tab.id }],
        );
        setActiveGroupId(targetGroupId);
      },
    );
  };
  const settings = () => openTab({ id: 'settings', title: '设置', kind: 'settings' });
  const openTask = async (task: TaskRef) => {
    const generation = ++taskNavigation.current;
    const isCurrent = () =>
      generation === taskNavigation.current && currentProject.current === task.projectId;
    setTaskError('');
    try {
      const read = await session.taskPort?.read({ task });
      if (!read || !isCurrent()) return;
      openTab(
        {
          id: `task:${task.projectId}:${task.taskId}:${task.fileId}`,
          title: read.metadata.title,
          kind: 'task',
          task,
        },
        isCurrent,
      );
    } catch (reason) {
      if (generation === taskNavigation.current && currentProject.current === task.projectId)
        setTaskError(reason instanceof Error ? reason.message : '任务打开失败。');
    }
  };
  const openTaskResource = async (target: ResourceTarget) => {
    const generation = ++taskNavigation.current;
    const projectId = currentProject.current;
    const isCurrent = () =>
      generation === taskNavigation.current && currentProject.current === projectId;
    const resolved = session.resolveResource ? await session.resolveResource(target) : target;
    if (!isCurrent()) return;
    setAgentExpanded(false);
    flushGroup(
      groupsRef.current.findIndex((group) => group.id === activeGroupRef.current),
      () => {
        if (!isCurrent()) return;
        const next = openResourceTab(
          { groups: groupsRef.current, activeGroupId: activeGroupRef.current },
          resolved,
          isResourceDirtyRef.current,
        );
        setGroups(next.groups);
        setActiveGroupId(next.activeGroupId);
      },
    );
  };
  const openLibrary = session.library
    ? () => openTab({ id: 'library', title: '文献库', kind: 'library' })
    : undefined;
  const view = (
    groupIndex: number,
    mode: import('./tab-state').FileViewMode | 'split' | 'split-render',
  ) =>
    setGroups((current) => {
      const group = current[groupIndex];
      const active = group?.tabs.find((tab) => tab.id === group.activeId);
      if (!active?.resource) return current;
      const key = resourceKey(active.resource);
      if (
        active.resource.locator.source === 'library' ||
        active.resource.locator.source === 'note' ||
        active.resource.locator.source === 'analysis'
      ) {
        if (mode !== 'source' && mode !== 'preview') return current;
        const preview = mode === 'preview';
        const target: TabItem = {
          ...active,
          id: `${key}${preview ? ':preview' : ''}`,
          kind: preview ? 'preview' : 'editor',
          transient: false,
          title: `${active.resource.name}${preview ? ' · 预览' : ''}`,
          editorMode: mode,
        };
        return current.map((item, index) =>
          index === groupIndex
            ? {
                ...item,
                tabs: [
                  ...item.tabs.filter(
                    (tab) =>
                      !tab.resource ||
                      resourceKey(tab.resource) !== key ||
                      (tab.kind !== 'editor' && tab.kind !== 'preview'),
                  ),
                  target,
                ],
                activeId: target.id,
              }
            : item,
        );
      }
      const projectFile = projectTarget(active.resource);
      if (!projectFile || active.resource.locator.source !== 'project') return current;
      const projectPath = projectFile.path;
      if (mode === 'split-render' || (mode === 'render' && /\.typ$/i.test(projectPath))) {
        if (!supportsManuscriptRendering(projectPath)) return current;
        return current.map((item, index) =>
          index !== groupIndex
            ? item
            : {
                ...item,
                tabs: item.tabs.map((tab) =>
                  tab.id === active.id
                    ? { ...tab, transient: false, editorMode: 'split-render' }
                    : tab,
                ),
              },
        );
      }
      const normalizedMode = mode === 'split' ? mode : normalizeFileViewMode(projectPath, mode);
      if (normalizedMode !== mode) return current;
      if (mode === 'split' && !isMarkdownPath(projectPath)) return current;
      if (mode === 'render' && !supportsManuscriptRendering(projectPath)) return current;
      const editor: TabItem = {
        ...active,
        id: key,
        kind: resourceTabKind(active.resource),
        transient: false,
        editorMode: normalizedMode === 'visual' ? 'visual' : 'source',
      };
      const preview: TabItem = {
        ...active,
        id: `${key}:preview`,
        kind: 'preview',
        transient: false,
        title: `${active.resource.name} · 预览`,
        editorMode: normalizedMode === 'render' ? 'render' : 'preview',
      };
      if (normalizedMode === 'split') {
        const first = current[0] ?? { id: 'a', tabs: [], activeId: null };
        const second = current[1] ?? { id: 'b', tabs: [], activeId: null };
        return [
          {
            ...first,
            tabs: [
              ...first.tabs.filter((tab) => tab.id !== editor.id && tab.id !== preview.id),
              editor,
            ],
            activeId: editor.id,
          },
          {
            ...second,
            tabs: [
              ...second.tabs.filter((tab) => tab.id !== preview.id && tab.id !== editor.id),
              preview,
            ],
            activeId: preview.id,
          },
        ];
      }
      const target = normalizedMode === 'preview' || normalizedMode === 'render' ? preview : editor;
      return current.map((item, index) =>
        index === groupIndex
          ? {
              ...item,
              tabs: [
                ...item.tabs.filter((tab) => tab.id !== active.id && tab.id !== target.id),
                target,
              ],
              activeId: target.id,
            }
          : item,
      );
    });

  useEffect(() => {
    const target = session.resourceTarget;
    if (!target) return;
    if (target.locator.source === 'project' && target.locator.projectId !== currentProject.current)
      return;
    taskNavigation.current++;
    setAgentExpanded(false);
    let live = true;
    flushGroup(
      groupsRef.current.findIndex((group) => group.id === activeGroupRef.current),
      () => {
        if (!live) return;
        const next = openResourceTab(
          { groups: groupsRef.current, activeGroupId: activeGroupRef.current },
          target,
          isResourceDirtyRef.current,
        );
        setGroups(next.groups);
        setActiveGroupId(next.activeGroupId);
      },
    );
    return () => {
      live = false;
    };
  }, [session.resourceTarget, flushGroup]);

  const content = (
    <AssistantRuntimeProvider runtime={runtime}>
      <ComposerDraft storageKey={session.draftKey} runtime={runtime} />
      <main
        className="shell"
        style={
          {
            '--pane-left-w': `${leftWidth}px`,
            '--pane-right-w': `${rightWidth}px`,
            '--dock-h': `${dockHeight}px`,
          } as CSSProperties
        }
      >
        {leftCollapsed ? (
          <ActivityRail
            onExpand={() => setLeftCollapsed(false)}
            openLibrary={openLibrary}
            openSessionSearch={session.openSessionSearch}
            openProjectOnboarding={session.openProjectOnboarding}
          />
        ) : (
          <ActivityPane
            status={session.status}
            connection={session.connection}
            sessions={session.sessions ?? []}
            activeSessionId={session.activeSessionId}
            selectSession={session.selectSession}
            createSession={session.createSession}
            theme={theme}
            onCycleTheme={() =>
              setTheme((current) => {
                const index = THEME_ORDER.indexOf(current);
                return THEME_ORDER[(index + 1) % THEME_ORDER.length] ?? 'system';
              })
            }
            onCollapse={() => setLeftCollapsed(true)}
            sessionNavigation={session.sessionNavigation}
            openSettings={session.controls ? settings : undefined}
            openLibrary={openLibrary}
            openSessionSearch={session.openSessionSearch}
            openProjectOnboarding={session.openProjectOnboarding}
          />
        )}

        {!leftCollapsed && (
          <PaneHandle
            label="调整左区宽度"
            orientation="vertical"
            className="pane-handle--left"
            varName="--pane-left-w"
            value={leftWidth}
            defaultValue={260}
            min={220}
            max={360}
            sign={1}
            reserve={() => rightRef.current + 490}
            onChange={setLeftWidth}
          />
        )}

        <ThreadPrimitive.Root className="center">
          <TabGroups
            groups={groups}
            onActivate={activateTab}
            onClose={closeTab}
            onSplit={splitGroup}
            renderResource={
              session.renderResource
                ? (target, mode, onDirty, viewId) =>
                    session.renderResource?.(target, mode, onDirty, viewId)
                : undefined
            }
            onPin={pinTab}
            renderSettings={session.controls}
            renderLibrary={session.library}
            renderTask={(task, viewId) => (
              <TaskPanel
                key={`${task.projectId}:${task.taskId}:${task.fileId}`}
                session={session}
                task={task}
                viewId={viewId}
                onOpenResource={openTaskResource}
              />
            )}
            renderPrograms={session.programs}
            onOpenPrograms={
              session.programs
                ? () =>
                    openTab({
                      id: `programs:${session.projectId}`,
                      title: '项目程序运行',
                      kind: 'programs',
                    })
                : undefined
            }
            onView={(groupIndex, mode) => {
              taskNavigation.current++;
              const group = groupsRef.current[groupIndex];
              const target = group?.tabs.find((tab) => tab.id === group.activeId)?.resource;
              void (
                target && session.flushResource ? session.flushResource(target) : Promise.resolve()
              ).then(
                () => view(groupIndex, mode),
                () => {},
              );
            }}
            contextName={session.executionContext?.project}
            onOpenSettings={session.controls ? settings : undefined}
          />
          {agentExpanded ? (
            <AgentOverlay
              ref={overlayRef}
              title={session.activeSessionTitle ?? activeSession?.title ?? 'Agent 会话'}
              messageKey={`${session.projectId ?? 'sample'}:${session.activeSessionId ?? ''}`}
              openFile={session.openMessageFile}
              openResource={session.openMessageResource}
              analysisSave={session.analysisSave}
              context={session.executionContext}
              reset={session.reset ? reset : undefined}
              onCollapse={() => setAgentExpanded(false)}
              cancel={session.cancel}
              loadEarlier={session.loadEarlier}
            />
          ) : (
            <>
              <PaneHandle
                label="调整 Agent 面板高度"
                orientation="horizontal"
                varName="--dock-h"
                value={dockHeight}
                defaultValue={180}
                min={120}
                max={320}
                sign={-1}
                onChange={setDockHeight}
              />
              <AgentDock
                messages={session.adapter.messages ?? []}
                context={session.executionContext}
                reset={session.reset ? reset : undefined}
                onExpand={() => setAgentExpanded(true)}
                cancel={session.cancel}
              />
            </>
          )}
        </ThreadPrimitive.Root>

        {!rightCollapsed && (
          <PaneHandle
            label="调整右区宽度"
            orientation="vertical"
            className="pane-handle--right"
            varName="--pane-right-w"
            value={rightWidth}
            defaultValue={300}
            min={260}
            max={420}
            sign={-1}
            reserve={() => leftRef.current + 490}
            onChange={setRightWidth}
          />
        )}

        {rightCollapsed ? (
          <AuxiliaryRail onExpand={() => setRightCollapsed(false)} />
        ) : (
          <AuxiliaryPane
            activeTab={auxiliaryTab}
            onTabChange={setAuxiliaryTab}
            libraryDetails={session.libraryDetails}
            fileTree={session.fileTree ?? []}
            tasks={session.tasks ?? []}
            taskNavigator={
              session.taskPort && session.projectId ? (
                <>
                  {taskError ? <p role="alert">{taskError}</p> : null}
                  {session.taskWatchError ? (
                    <p role="alert">自动更新暂不可用：{session.taskWatchError}</p>
                  ) : null}
                  <TaskList
                    port={session.taskPort}
                    projectId={session.projectId}
                    selectionKey={`${activeGroup?.id ?? ''}:${activeGroup?.activeId ?? ''}`}
                    revision={session.taskRevision ?? 0}
                    {...(session.taskDraftKey ? { draftKey: session.taskDraftKey } : {})}
                    onOpen={(task) => void openTask(task)}
                    {...(taskCreation
                      ? { creation: ({ operationId }) => taskCreation(operationId) }
                      : {})}
                  />
                </>
              ) : undefined
            }
            materials={session.materials}
            selectedMaterials={session.selectedMaterials}
            toggleMaterial={session.toggleMaterial}
            onCollapse={() => setRightCollapsed(true)}
            fileNavigator={
              typeof session.fileNavigator === 'function'
                ? session.fileNavigator(activeFile)
                : session.fileNavigator
            }
          />
        )}
        <StatusBar
          key={`${session.projectId ?? 'sample'}:${session.activeSessionId ?? ''}`}
          session={session}
        />
        {session.sessionSearchDialog}
        {session.projectOnboardingDialog}
        {session.projectTrustDialog}
      </main>
    </AssistantRuntimeProvider>
  );
  return (
    <ContextContributionProvider
      items={session.contextItems}
      sendAnnotations={session.sendAnnotations}
      appendContextItems={session.appendContextItems}
      removeContextItem={session.removeContextItem}
      updateContextComment={session.updateContextComment}
      contextError={session.contextError}
      publishContext={session.publishContext}
      activeViewId={
        activeResource ||
        activeGroup?.tabs.find((tab) => tab.id === activeGroup.activeId)?.kind === 'task'
          ? activeGroupId
          : activeGroup?.tabs.find((tab) => tab.id === activeGroup.activeId)?.kind === 'library'
            ? 'library'
            : null
      }
      receiver={
        session.projectId && session.activeSessionId
          ? { projectId: session.projectId, sessionId: session.activeSessionId }
          : null
      }
    >
      <DelegationContext.Provider value={session.delegations}>{content}</DelegationContext.Provider>
    </ContextContributionProvider>
  );
}
