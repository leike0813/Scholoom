import {
  StatusBar as StatusBarView,
  useStatusBar,
  useStatusBarItem,
} from '@scholoom/workbench-shell';
import { useState } from 'react';
import type { WorkbenchNotice, WorkbenchSession } from '../session';
import { Menu } from './menu';

const severityOrder = { error: 0, warning: 1, info: 2 };
const noNotices: readonly WorkbenchNotice[] = [];

/** 内置贡献与外部条目共用注册表，详情内容只属于工作台自己的通知入口。 */
export function StatusBar({ session }: { session: WorkbenchSession }) {
  const service = useStatusBar();
  const [open, setOpen] = useState(false);
  const notices = [...(session.notices ?? noNotices)].sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity],
  );
  const first = notices[0];
  useStatusBarItem(
    'workbench',
    session.executionStatus
      ? {
          id: 'execution',
          text: session.executionStatus,
          ariaLabel: '执行状态',
          tooltip: session.executionStatus,
          icon: 'activity',
          announce: true,
          priority: 100,
        }
      : undefined,
  );
  useStatusBarItem(
    'workbench',
    {
      id: 'notifications',
      text: `通知 ${notices.length}${first ? ` · ${first.summary}` : ''}`,
      ariaLabel: '工作台通知',
      tooltip: first?.summary ?? '暂无通知',
      alignment: 'right',
      priority: 100,
      icon: first?.severity === 'error' ? 'error' : 'notifications',
      tone:
        first?.severity === 'error'
          ? 'error'
          : first?.severity === 'warning'
            ? 'warning'
            : 'neutral',
      announce: true,
    },
    () => setOpen((value) => !value),
  );
  useStatusBarItem(
    'workbench',
    session.projectTrust
      ? {
          id: 'project-trust',
          text: session.projectTrust.state === 'pending' ? '信任待确认' : '受限模式',
          ariaLabel: '项目访问状态',
          tooltip: '确认项目访问',
          icon: 'lock',
          alignment: 'right',
          priority: 50,
        }
      : undefined,
    session.projectTrust?.request,
  );

  return (
    <StatusBarView
      label="状态栏"
      renderItem={(item, content) => {
        if (item.owner !== 'workbench' || item.id !== 'notifications') return undefined;
        return (
          <Menu
            label={item.ariaLabel ?? item.text}
            title={item.tooltip}
            summary={content}
            className={`statusbar__notifications menu--up statusbar__item statusbar__item--${item.tone ?? 'neutral'}`}
            open={open}
            onOpenChange={setOpen}
            onActivate={() => service.activate(item.owner, item.id)}
          >
            <section aria-label="工作台通知详情">
              {notices.length ? (
                notices.map((notice) => (
                  <div key={notice.id} className="statusbar__notice">
                    {notice.content}
                  </div>
                ))
              ) : (
                <p className="empty-hint">暂无通知</p>
              )}
            </section>
          </Menu>
        );
      }}
    />
  );
}
