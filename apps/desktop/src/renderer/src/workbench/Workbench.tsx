import type { TaskRef } from '@scholoom/protocol';
import {
  activeTab,
  openTab as showTab,
  type ThemeMode,
  useTabLayout,
  WorkbenchShell,
} from '@scholoom/workbench-shell';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ContextContributionProvider } from './context-contributions';
import { projectTarget, type ResourceTarget } from './resource-controller';
import type { WorkbenchSession } from './session';
import { ActivityPane, ActivityRail } from './shell/ActivityPane';
import { AuxiliaryPane, AuxiliaryRail, type AuxiliaryTabId } from './shell/AuxiliaryPane';
import { DelegationContext } from './shell/DelegationCall';
import { StatusBar } from './shell/StatusBar';
import { workbenchTabViews } from './shell/workbenchTabViews';
import {
  normalizeLegacyTab,
  openResourceTab,
  setFileView,
  type TabItem,
  type WorkbenchTabState,
} from './tab-state';
import { TaskList } from './tasks/TaskList';
import { TaskPanel } from './tasks/TaskPanel';
import { WorkbenchAgentPanel } from './WorkbenchAgentPanel';
import '@scholoom/workbench-shell/styles.css';
import '@scholoom/library-ui/styles.css';
import './library/library.css';

const THEME_ORDER: readonly ThemeMode[] = ['system', 'light', 'dark'];
const isGlobalTab = (tab: TabItem) =>
  tab.resource?.locator.source === 'library' ||
  tab.resource?.locator.source === 'note' ||
  tab.resource?.locator.source === 'analysis' ||
  tab.kind === 'library' ||
  tab.kind === 'settings';

export function Workbench({ session }: { session: WorkbenchSession }) {
  const [auxiliaryTab, setAuxiliaryTab] = useState<AuxiliaryTabId>('files');
  const [agentExpanded, setAgentExpanded] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('system');
  const agentInput = useRef<HTMLTextAreaElement>(null);
  const agentTrigger = useRef<HTMLButtonElement>(null);
  const [taskError, setTaskError] = useState('');
  const taskNavigation = useRef(0);
  const [layout, setLayout] = useState<WorkbenchTabState>(() => {
    const tabs = (session.initialTabs ?? []).flatMap((tab) => normalizeLegacyTab(tab) ?? []);
    return tabs.length
      ? { groups: [{ id: 'a', tabs, activeId: tabs[0]?.id ?? null }], activeGroupId: 'a' }
      : { groups: [], activeGroupId: null };
  });
  const { groups, activeGroupId } = layout;
  const projectLayouts = useRef(new Map<string, WorkbenchTabState>());
  const projectId = session.projectId ?? 'sample';
  const currentProject = useRef(projectId);
  const contextKey = JSON.stringify([projectId, session.activeSessionId]);
  const previousContext = useRef(contextKey);
  useLayoutEffect(() => {
    if (previousContext.current !== contextKey) {
      previousContext.current = contextKey;
      taskNavigation.current++;
    }
  }, [contextKey]);
  useLayoutEffect(() => {
    if (projectId === currentProject.current) return;
    projectLayouts.current.set(currentProject.current, {
      activeGroupId,
      groups: groups.flatMap((group) => {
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
    });
    currentProject.current = projectId;
    const saved = projectLayouts.current.get(projectId);
    const restored = [...(saved?.groups ?? [])];
    groups.forEach((group, position) => {
      const tabs = group.tabs.filter(isGlobalTab);
      if (!tabs.length) return;
      const index = restored.findIndex((target) => target.id === group.id);
      const target = restored[index];
      const activeId =
        target?.activeId ??
        (tabs.some((tab) => tab.id === group.activeId) ? group.activeId : (tabs[0]?.id ?? null));
      const combined = { ...group, tabs: [...(target?.tabs ?? []), ...tabs], activeId };
      if (index >= 0) restored[index] = combined;
      else restored.splice(position, 0, combined);
    });
    setLayout({
      groups: restored,
      activeGroupId: restored.some((group) => group.id === saved?.activeGroupId)
        ? (saved?.activeGroupId ?? null)
        : (restored[0]?.id ?? null),
    });
  }, [projectId, groups, activeGroupId]);

  const resolveFiles = useRef(session.resolveFiles);
  resolveFiles.current = session.resolveFiles;
  const fileIds = JSON.stringify([
    ...new Set(
      groups.flatMap((group) =>
        group.tabs.flatMap(({ resource }) => {
          const locator = resource?.locator;
          return locator?.source === 'project' && locator.projectId === projectId && locator.fileId
            ? [locator.fileId]
            : [];
        }),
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
      setLayout((current) => {
        let changed = false;
        const next = current.groups.map((group) => {
          const tabs = group.tabs.map((tab) => {
            const locator = tab.resource?.locator;
            const path =
              locator?.source === 'project' && locator.fileId && locator.projectId === projectId
                ? paths.get(locator.fileId)
                : undefined;
            if (!path || !tab.resource || locator?.source !== 'project' || path === locator.path)
              return tab;
            changed = true;
            const name = path.split('/').at(-1) ?? path;
            return {
              ...tab,
              title: `${name}${tab.kind === 'preview' ? ' · 预览' : ''}`,
              resource: { ...tab.resource, name, locator: { ...locator, path } },
            };
          });
          return { ...group, tabs };
        });
        return changed ? { ...current, groups: next } : current;
      });
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, [fileIds, session.fileRevision, projectId]);

  const changeLayout = useTabLayout(layout, setLayout, {
    contextKey,
    beforeLeave: ({ resource }) => (resource ? session.flushResource?.(resource) : undefined),
  });
  const markTabNavigation = () => {
    taskNavigation.current++;
  };
  const pinTab = (groupId: string, tabId: string) => {
    setLayout((current) => {
      const group = current.groups.find((item) => item.id === groupId);
      const tab = group?.tabs.find((item) => item.id === tabId);
      if (!group || !tab?.transient) return current;
      return {
        ...current,
        groups: current.groups.map((item) =>
          item === group
            ? {
                ...item,
                tabs: item.tabs.map((candidate) =>
                  candidate === tab ? { ...tab, transient: false } : candidate,
                ),
              }
            : item,
        ),
      };
    });
  };
  const activeGroup = groups.find((group) => group.id === activeGroupId);
  const selectedTab = activeTab(activeGroup);
  const activeResource = selectedTab?.resource;
  const activeFile = activeResource ? projectTarget(activeResource) : undefined;
  const taskCreation = session.taskCreation;
  const openTab = (tab: TabItem, isCurrent?: () => boolean) => {
    if (!isCurrent) markTabNavigation();
    changeLayout((current) => showTab(current, tab), {
      ...(isCurrent ? { isCurrent } : {}),
      onCommit: () => setAgentExpanded(false),
    });
  };
  const settings = () => openTab({ id: 'settings', title: '设置', kind: 'settings' });
  const isResourceDirty = useRef(session.isResourceDirty);
  const dockExpanded = useRef(agentExpanded);
  useLayoutEffect(() => {
    isResourceDirty.current = session.isResourceDirty;
    dockExpanded.current = agentExpanded;
  }, [agentExpanded, session.isResourceDirty]);
  const openResource = useCallback(
    (target: ResourceTarget, isCurrent: () => boolean) => {
      const resource = dockExpanded.current ? { ...target, focusOnOpen: false as const } : target;
      changeLayout((current) => openResourceTab(current, resource, isResourceDirty.current), {
        isCurrent,
        onCommit: () => setAgentExpanded(false),
      });
    },
    [changeLayout],
  );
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
    openResource(resolved, isCurrent);
  };
  const openLibrary = session.library
    ? () => openTab({ id: 'library', title: '文献库', kind: 'library' })
    : undefined;

  useEffect(() => {
    const target = session.resourceTarget;
    if (!target) return;
    if (target.locator.source === 'project' && target.locator.projectId !== currentProject.current)
      return;
    const generation = ++taskNavigation.current;
    let live = true;
    openResource(target, () => live && generation === taskNavigation.current);
    return () => {
      live = false;
    };
  }, [session.resourceTarget, openResource]);

  const content = (
    <WorkbenchShell
      className="product-workbench"
      keyboardTarget={document.body}
      theme={theme}
      layout={layout}
      changeLayout={changeLayout}
      onTabNavigation={markTabNavigation}
      labels={{
        group: (position) => `标签组 ${position}`,
        close: (title) => `关闭 ${title}`,
        split: '向右拆分',
        merge: '合并回左组',
      }}
      views={workbenchTabViews({
        session,
        onPinTab: pinTab,
        onView: (groupId, mode) => {
          markTabNavigation();
          changeLayout((current) => setFileView(current, groupId, mode), {
            leaveActiveIn: groupId,
          });
        },
        renderTask: (task, viewId) => (
          <TaskPanel
            key={`${task.projectId}:${task.taskId}:${task.fileId}`}
            session={session}
            task={task}
            viewId={viewId}
            onOpenResource={openTaskResource}
          />
        ),
        onOpenPrograms: session.programs
          ? () =>
              openTab({
                id: `programs:${session.projectId}`,
                title: '项目程序运行',
                kind: 'programs',
              })
          : undefined,
        onOpenSettings: session.controls ? settings : undefined,
      })}
      left={{
        resizeLabel: '调整左区宽度',
        render: ({ collapsed, toggle, triggerRef, contentId }) =>
          collapsed ? (
            <ActivityRail
              onExpand={toggle}
              collapseTriggerRef={triggerRef}
              contentId={contentId}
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
              onCollapse={toggle}
              collapseTriggerRef={triggerRef}
              contentId={contentId}
              sessionNavigation={session.sessionNavigation}
              openSettings={session.controls ? settings : undefined}
              openLibrary={openLibrary}
              openSessionSearch={session.openSessionSearch}
              openProjectOnboarding={session.openProjectOnboarding}
            />
          ),
      }}
      right={{
        resizeLabel: '调整右区宽度',
        render: ({ collapsed, toggle, triggerRef, contentId }) =>
          collapsed ? (
            <AuxiliaryRail
              onExpand={toggle}
              collapseTriggerRef={triggerRef}
              contentId={contentId}
            />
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
              onCollapse={toggle}
              collapseTriggerRef={triggerRef}
              contentId={contentId}
              fileNavigator={
                typeof session.fileNavigator === 'function'
                  ? session.fileNavigator(activeFile)
                  : session.fileNavigator
              }
            />
          ),
      }}
      dock={{
        expanded: agentExpanded,
        onExpandedChange: setAgentExpanded,
        resizeLabel: '调整 Agent 面板高度',
        initialFocus: agentInput,
        trigger: agentTrigger,
        content: (
          <WorkbenchAgentPanel
            session={session}
            expanded={agentExpanded}
            setExpanded={setAgentExpanded}
            inputRef={agentInput}
            expandRef={agentTrigger}
          />
        ),
      }}
      statusBar={<StatusBar key={contextKey} session={session} />}
    >
      {session.sessionSearchDialog}
      {session.projectOnboardingDialog}
      {session.projectTrustDialog}
    </WorkbenchShell>
  );

  return (
    <ContextContributionProvider
      items={session.contextItems}
      appendContextItems={session.appendContextItems}
      removeContextItem={session.removeContextItem}
      updateContextComment={session.updateContextComment}
      contextError={session.contextError}
      publishContext={session.publishContext}
      activeViewId={
        activeResource || selectedTab?.kind === 'task'
          ? (selectedTab?.id ?? null)
          : selectedTab?.kind === 'library'
            ? 'library'
            : null
      }
      receiver={
        session.projectId && session.activeSessionId
          ? { projectId: session.projectId, sessionId: session.activeSessionId }
          : null
      }
    >
      <DelegationContext.Provider value={session.delegations}>
        <main>{content}</main>
      </DelegationContext.Provider>
    </ContextContributionProvider>
  );
}
