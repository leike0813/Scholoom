import { supportsManuscriptRendering } from '@scholoom/protocol';
import type { TabViews } from '@scholoom/workbench-shell';
import type { ReactNode } from 'react';
import { readerKindForName } from '../reader-material';
import type { WorkbenchSession } from '../session';
import {
  isMarkdownPath,
  isTypstPath,
  normalizeFileViewMode,
  type TabItem,
  type TabKind,
  type WorkbenchFileView,
} from '../tab-state';
import { IconEdit, IconLibrary, IconPreview, IconReader, IconSettings } from './icons';

const kindLabels: Record<TabKind, { title: string; description: string }> = {
  programs: { title: '项目程序运行', description: '' },
  settings: { title: '设置', description: '' },
  task: { title: '研究任务', description: '' },
  library: { title: '文献库', description: '文献库界面将在后续变更接入，此页为框架占位。' },
  reader: { title: '阅读器', description: '阅读器界面将在后续变更接入，此页为框架占位。' },
  editor: { title: '编辑器', description: '编辑器界面将在后续变更接入，此页为框架占位。' },
  preview: { title: '交互预览', description: '交互预览界面将在后续变更接入，此页为框架占位。' },
};

const kindIcons: Record<TabKind, () => ReactNode> = {
  programs: IconPreview,
  settings: IconSettings,
  task: IconEdit,
  library: IconLibrary,
  reader: IconReader,
  editor: IconEdit,
  preview: IconPreview,
};

function TabPlaceholder({ kind }: { kind: TabKind }) {
  const label = kindLabels[kind];
  return (
    <div className="tab-placeholder">
      <h3>{label.title}</h3>
      <p>{label.description}</p>
    </div>
  );
}

export function workbenchTabViews({
  session,
  onPinTab,
  onView,
  renderTask,
  onOpenPrograms,
  onOpenSettings,
}: {
  session: WorkbenchSession;
  onPinTab: (groupId: string, tabId: string) => void;
  onView: (groupId: string, mode: WorkbenchFileView) => void;
  renderTask: (task: NonNullable<TabItem['task']>, viewId: string) => ReactNode;
  onOpenPrograms?: (() => void) | undefined;
  onOpenSettings?: (() => void) | undefined;
}): TabViews<TabItem> {
  const programs = onOpenPrograms ? (
    <button type="button" className="btn" onClick={onOpenPrograms}>
      项目程序运行
    </button>
  ) : null;
  return {
    empty: (
      <>
        <h2>当前没有打开的内容</h2>
        <p>
          {session.executionContext?.project
            ? `当前工作区：${session.executionContext.project}。`
            : ''}
          从文件树或 Agent 会话打开材料后，会在这里以 tab 呈现。
        </p>
        {programs}
        {onOpenSettings ? (
          <div className="center-empty__actions">
            <button type="button" className="btn" onClick={onOpenSettings}>
              打开设置
            </button>
          </div>
        ) : null}
      </>
    ),
    onPinTab,
    renderTitleActions: () => programs,
    renderTabIcon(tab) {
      const Icon = kindIcons[tab.kind];
      return <Icon />;
    },
    renderTab(active, groupId) {
      if (active.resource && session.renderResource) {
        const path =
          active.resource.locator.source === 'project' ? active.resource.locator.path : '';
        return session.renderResource(
          active.resource,
          normalizeFileViewMode(
            path || active.resource.name,
            active.editorMode ?? (active.kind === 'preview' ? 'preview' : 'source'),
          ),
          active.transient ? () => onPinTab(groupId, active.id) : undefined,
          active.id,
        );
      }
      if (active.kind === 'task' && active.task) return renderTask(active.task, active.id);
      if (active.kind === 'programs' && session.programs) return session.programs;
      if (active.kind === 'library' && session.library) return session.library;
      if (active.kind === 'settings') return session.controls;
      return <TabPlaceholder kind={active.kind} />;
    },
    renderToolbar(active, groupId) {
      const resource = active?.resource;
      const isLibraryText =
        (resource?.locator.source === 'library' ||
          resource?.locator.source === 'note' ||
          resource?.locator.source === 'analysis') &&
        !readerKindForName(resource.originalName ?? resource.name) &&
        /\.(txt|md|markdown|qmd|rst|csv|json|ya?ml|toml|bib|tex|typ)$/i.test(
          resource.originalName ?? resource.name,
        );
      const projectPath =
        resource?.locator.source === 'project' ? (resource.locator.path ?? '') : '';
      const filePath = projectPath || resource?.originalName || resource?.name || '';
      const isProjectText =
        resource?.locator.source === 'project' &&
        /\.(md|markdown|qmd|tex|typ|txt|rst|csv|json|ya?ml|toml|bib)$/i.test(projectPath);
      const markdown = isMarkdownPath(projectPath);
      if (!isLibraryText && !isProjectText) return null;
      return (
        <div className="file-view-controls">
          <button type="button" className="btn" onClick={() => onView(groupId, 'source')}>
            源码
          </button>
          {!isTypstPath(filePath) ? (
            <button type="button" className="btn" onClick={() => onView(groupId, 'preview')}>
              预览
            </button>
          ) : null}
          {isProjectText ? (
            <>
              {markdown ? (
                <>
                  <button type="button" className="btn" onClick={() => onView(groupId, 'visual')}>
                    可视编辑
                  </button>
                  <button type="button" className="btn" onClick={() => onView(groupId, 'split')}>
                    并排预览
                  </button>
                </>
              ) : null}
              {supportsManuscriptRendering(projectPath) ? (
                <>
                  <button type="button" className="btn" onClick={() => onView(groupId, 'render')}>
                    完整排版
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onView(groupId, 'split-render')}
                  >
                    并排排版
                  </button>
                </>
              ) : null}
            </>
          ) : null}
        </div>
      );
    },
  };
}
