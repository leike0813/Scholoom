import { type KeyboardEvent, type ReactNode, useId } from 'react';
import { activeTab, type TabGroup, type TabLayout, type WorkbenchTab } from './layout.js';

export interface TabViews<T extends WorkbenchTab> {
  empty?: ReactNode;
  renderTab: (tab: T, groupId: string) => ReactNode;
  renderTabIcon?: (tab: T) => ReactNode;
  renderToolbar?: (tab: T, groupId: string) => ReactNode;
  renderTitleActions?: (groupId: string) => ReactNode;
  onPinTab?: (groupId: string, tabId: string) => void;
}

export interface TabLabels {
  group: (position: number) => string;
  close: (title: string) => string;
  split: string;
  merge: string;
}

function tabKeyDown<T extends WorkbenchTab>(
  event: KeyboardEvent<HTMLButtonElement>,
  group: TabGroup<T>,
  id: string,
  activate: (groupId: string, tabId: string, focus?: HTMLElement | null) => void,
) {
  const { tabs } = group;
  const index = tabs.findIndex((tab) => tab.id === id);
  let next: number;
  switch (event.key) {
    case 'ArrowLeft':
      next = (index - 1 + tabs.length) % tabs.length;
      break;
    case 'ArrowRight':
      next = (index + 1) % tabs.length;
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = tabs.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  const target = tabs[next];
  if (target && target.id !== id)
    activate(
      group.id,
      target.id,
      event.currentTarget
        .closest('[role="tablist"]')
        ?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(target.id)}"]`),
    );
}

export function TabGroups<T extends WorkbenchTab>({
  layout,
  views,
  labels,
  onActivate,
  onClose,
  onSplit,
  onMerge,
}: {
  layout: TabLayout<T>;
  views: TabViews<T>;
  labels: TabLabels;
  onActivate: (groupId: string, tabId: string, focus?: HTMLElement | null) => void;
  onClose: (groupId: string, tabId: string, trigger: HTMLElement) => void;
  onSplit: (trigger: HTMLElement) => void;
  onMerge: (trigger: HTMLElement) => void;
}) {
  const base = useId();
  if (!layout.groups.length) return <div className="center-empty">{views.empty}</div>;
  return (
    <div className="tab-groups">
      {layout.groups.map((group, index) => {
        const active = activeTab(group);
        const groupId = `${base}-${encodeURIComponent(group.id)}`;
        const title = labels.group(index + 1);
        return (
          <section
            className="tab-group"
            key={group.id}
            aria-label={title}
            data-tab-group={group.id}
          >
            <header className="tab-bar">
              <div className="tab-list" role="tablist">
                {group.tabs.map((tab) => {
                  const selected = tab.id === active?.id;
                  return (
                    <div
                      key={tab.id}
                      className={`tab${selected ? ' tab--active' : ''}${tab.transient ? ' tab--transient' : ''}`}
                    >
                      <button
                        type="button"
                        role="tab"
                        id={`${groupId}-tab-${encodeURIComponent(tab.id)}`}
                        aria-controls={selected ? `${groupId}-content` : undefined}
                        data-tab-id={tab.id}
                        tabIndex={selected ? 0 : -1}
                        aria-selected={selected}
                        className="tab__select"
                        onClick={() => onActivate(group.id, tab.id)}
                        onDoubleClick={() => views.onPinTab?.(group.id, tab.id)}
                        onKeyDown={(event) => tabKeyDown(event, group, tab.id, onActivate)}
                      >
                        {views.renderTabIcon?.(tab)}
                        <span className="tab__title">{tab.title}</span>
                      </button>
                      <button
                        type="button"
                        className="tab__close"
                        aria-label={labels.close(tab.title)}
                        onClick={(event) => onClose(group.id, tab.id, event.currentTarget)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
              {views.renderTitleActions?.(group.id)}
              {layout.groups.length === 1 || index === 1 ? (
                <button
                  type="button"
                  className="tab-bar__action"
                  title={layout.groups.length === 1 ? labels.split : labels.merge}
                  aria-label={layout.groups.length === 1 ? labels.split : labels.merge}
                  disabled={layout.groups.length === 1 && group.tabs.length < 2}
                  onClick={(event) =>
                    (layout.groups.length === 1 ? onSplit : onMerge)(event.currentTarget)
                  }
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor">
                    <rect x="2.5" y="4" width="15" height="12" rx="2" />
                    <path
                      d={
                        layout.groups.length === 1
                          ? 'M10 4v12M13 10h3'
                          : 'M10 4v12M7 10h7m-7 0 2-2m-2 2 2 2'
                      }
                    />
                  </svg>
                </button>
              ) : null}
            </header>
            {active ? views.renderToolbar?.(active, group.id) : null}
            <div
              className="tab-content"
              role="tabpanel"
              id={`${groupId}-content`}
              aria-labelledby={active && `${groupId}-tab-${encodeURIComponent(active.id)}`}
            >
              {active ? views.renderTab(active, group.id) : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}
