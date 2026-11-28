/**
 * 条目详情面板容器
 * Sidenav + 滚动内容区 + 懒渲染
 */
import type { KernelClient } from '@scholoom/client';
import type { TrackDownload } from '@scholoom/library-ui/workbench';
import type {
  LibraryAttachment,
  LibraryBatch,
  LibraryNote,
  LibrarySource,
  ResourceRef,
} from '@scholoom/protocol';
import { type ReactNode, useRef, useState } from 'react';
import { AnalysesSection } from './AnalysesSection';
import { AttachmentsSection } from './AttachmentsSection';
import { CatalogItemSidenav, type SidenavSection } from './CatalogItemSidenav';
import { ReadingSection } from './ReadingSection';
import { TrashActions } from './TrashActions';

interface CatalogItemPaneProps {
  entry: LibrarySource | null;
  client: KernelClient;
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  libraryId?: string | undefined;
  tick: number;
  metadata: ReactNode;
  onBatch: (batch: LibraryBatch) => void;
  trackDownload?: TrackDownload | undefined;
  onOpenResource?: ((material: LibraryAttachment) => void) | undefined;
  onOpenNote?: ((note: LibraryNote, libraryId: string) => void) | undefined;
  onOpenAnalysis?:
    | ((
        ref: Extract<ResourceRef, { source: 'analysis' }>,
        stillCurrent: () => boolean,
      ) => Promise<void>)
    | undefined;
}

export function CatalogItemPane({
  entry,
  client,
  enabled,
  readable,
  writable,
  libraryId,
  tick,
  metadata,
  onBatch,
  trackDownload,
  onOpenResource,
  onOpenNote,
  onOpenAnalysis,
}: CatalogItemPaneProps) {
  const [activeSection, setActiveSection] = useState<SidenavSection>('metadata');
  const contentRef = useRef<HTMLDivElement>(null);

  if (!entry) {
    return (
      <div className="catalog-item-pane-empty">
        <p>选择条目查看详情</p>
      </div>
    );
  }

  // 滚动到对应分区
  const handleSectionChange = (section: SidenavSection) => {
    setActiveSection(section);
    const container = contentRef.current;
    if (container) {
      const sectionEl = container.querySelector(`#section-${section}`);
      if (sectionEl) {
        sectionEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  return (
    <section className="catalog-item-pane" aria-label="题录详情">
      <CatalogItemSidenav activeSection={activeSection} onSectionChange={handleSectionChange} />
      <div className="catalog-item-pane-content" ref={contentRef}>
        {libraryId ? (
          <div className="catalog-section">
            <div className="catalog-section-header">
              <span>{entry.metadata.title}</span>
            </div>
            <TrashActions
              key={`${libraryId}:${entry.id}:${entry.revision}`}
              client={client}
              libraryId={libraryId}
              target={{ kind: 'source', id: entry.id }}
              revision={entry.revision}
              title={entry.metadata.title}
              writable={enabled && writable && readable}
            />
          </div>
        ) : null}
        {metadata}
        <p role="status" aria-label="附件登记状态">
          {entry.attachmentState === 'recorded' ? '已有附件登记' : '附件未取得'}
          {entry.metadataOrigin === 'filename' ? ' · 待核对（文件名）' : ''}
        </p>
        <AttachmentsSection
          client={client}
          libraryId={libraryId}
          enabled={enabled}
          readable={readable}
          writable={writable}
          sourceId={entry.id}
          tick={tick}
          onBatch={onBatch}
          trackDownload={trackDownload}
          onOpenResource={onOpenResource}
        />
        {libraryId ? (
          <AnalysesSection
            key={`${libraryId}:${entry.id}`}
            client={client}
            libraryId={libraryId}
            sourceId={entry.id}
            enabled={enabled}
            readable={readable}
            tick={tick}
            onOpenAnalysis={onOpenAnalysis}
          />
        ) : null}
        {libraryId ? (
          <ReadingSection
            client={client}
            libraryId={libraryId}
            sourceId={entry.id}
            enabled={enabled}
            readable={readable}
            writable={writable}
            tick={tick}
            onOpenNote={onOpenNote}
          />
        ) : null}
      </div>
    </section>
  );
}
