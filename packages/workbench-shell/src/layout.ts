export interface WorkbenchTab {
  id: string;
  title: string;
  transient?: boolean;
}

export interface TabGroup<T extends WorkbenchTab = WorkbenchTab> {
  id: string;
  tabs: readonly T[];
  activeId: string | null;
}

export interface TabLayout<T extends WorkbenchTab = WorkbenchTab> {
  groups: readonly TabGroup<T>[];
  activeGroupId: string | null;
}

export function activeTab<T extends WorkbenchTab>(group: TabGroup<T> | undefined) {
  return group?.tabs.find((tab) => tab.id === group.activeId) ?? group?.tabs[0];
}

const emptyGroup = (id: string) => ({ id, tabs: [], activeId: null });
const otherGroupId = (id: string) => (id === 'a' ? 'b' : 'a');

export function activateTab<T extends WorkbenchTab>(
  layout: TabLayout<T>,
  groupId: string,
  tabId: string,
): TabLayout<T> {
  const group = layout.groups.find((item) => item.id === groupId);
  if (!group?.tabs.some((tab) => tab.id === tabId)) return layout;
  if (group.activeId === tabId && layout.activeGroupId === groupId) return layout;
  return {
    groups: layout.groups.map((item) => (item === group ? { ...group, activeId: tabId } : item)),
    activeGroupId: groupId,
  };
}

export function openTab<T extends WorkbenchTab>(layout: TabLayout<T>, tab: T): TabLayout<T> {
  const existing = layout.groups.find((group) => group.tabs.some((item) => item.id === tab.id));
  const group =
    existing ?? layout.groups.find((item) => item.id === layout.activeGroupId) ?? layout.groups[0];
  if (!group) return { groups: [{ id: 'a', tabs: [tab], activeId: tab.id }], activeGroupId: 'a' };
  const tabs = existing
    ? group.tabs.map((item) => (item.id === tab.id ? tab : item))
    : [...group.tabs, tab];
  return {
    groups: layout.groups.map((item) =>
      item === group ? { ...group, tabs, activeId: tab.id } : item,
    ),
    activeGroupId: group.id,
  };
}

export function closeTab<T extends WorkbenchTab>(
  layout: TabLayout<T>,
  groupId: string,
  tabId: string,
): TabLayout<T> {
  const group = layout.groups.find((item) => item.id === groupId);
  if (!group?.tabs.some((tab) => tab.id === tabId)) return layout;
  const tabs = group.tabs.filter((tab) => tab.id !== tabId);
  const groups = layout.groups
    .map((item) =>
      item === group
        ? {
            ...group,
            tabs,
            activeId: group.activeId === tabId ? (tabs[0]?.id ?? null) : group.activeId,
          }
        : item,
    )
    .filter((item) => item.tabs.length > 0);
  return {
    groups,
    activeGroupId: groups.some((item) => item.id === layout.activeGroupId)
      ? layout.activeGroupId
      : (groups[0]?.id ?? null),
  };
}

export function canSplitTabGroup<T extends WorkbenchTab>(layout: TabLayout<T>): boolean {
  return layout.groups.length === 1 && (layout.groups[0]?.tabs.length ?? 0) >= 2;
}

export function splitTabGroup<T extends WorkbenchTab>(layout: TabLayout<T>): TabLayout<T> {
  const group = layout.groups[0];
  const active = activeTab(group);
  if (!canSplitTabGroup(layout) || !group || !active) return layout;
  const tabs = group.tabs.filter((tab) => tab.id !== active.id);
  const id = otherGroupId(group.id);
  return {
    groups: [
      { ...group, tabs, activeId: tabs[0]?.id ?? null },
      {
        id,
        tabs: [active.transient ? { ...active, transient: false } : active],
        activeId: active.id,
      },
    ],
    activeGroupId: id,
  };
}

export function mergeTabGroups<T extends WorkbenchTab>(layout: TabLayout<T>): TabLayout<T> {
  const [left, right] = layout.groups;
  if (!left || !right) return layout;
  const active = activeTab(layout.activeGroupId === right.id ? right : left);
  return {
    groups: [{ ...left, tabs: [...left.tabs, ...right.tabs], activeId: active?.id ?? null }],
    activeGroupId: left.id,
  };
}

export function showTabsBeside<T extends WorkbenchTab>(
  layout: TabLayout<T>,
  leftTab: T,
  rightTab: T,
): TabLayout<T> {
  const left = layout.groups[0] ?? emptyGroup('a');
  const right = layout.groups[1] ?? emptyGroup(otherGroupId(left.id));
  const place = (group: TabGroup<T>, tab: T): TabGroup<T> => ({
    ...group,
    tabs: [...group.tabs.filter(({ id }) => id !== leftTab.id && id !== rightTab.id), tab],
    activeId: tab.id,
  });
  return {
    groups: [place(left, leftTab), place(right, rightTab)],
    activeGroupId: layout.activeGroupId === right.id ? right.id : left.id,
  };
}
