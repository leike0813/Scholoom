import type { KernelClient } from '@scholoom/client';
import type { TrackDownload } from '@scholoom/library-ui/workbench';
import type { LibraryAttachment, LibraryBatch } from '@scholoom/protocol';
import { AttachmentsPanel } from '../AttachmentsPanel';

export function AttachmentsSection({
  client,
  libraryId,
  enabled,
  readable,
  writable,
  sourceId,
  tick,
  onBatch,
  onOpenResource,
  trackDownload,
}: {
  client: KernelClient;
  libraryId?: string | undefined;
  enabled: boolean;
  readable: boolean;
  writable: boolean;
  sourceId: string;
  tick: number;
  onBatch: (batch: LibraryBatch) => void;
  onOpenResource?: ((material: LibraryAttachment) => void) | undefined;
  trackDownload?: TrackDownload | undefined;
}) {
  return (
    <div className="catalog-section" data-section="attachments" id="section-attachments">
      <div className="catalog-section-header">附件</div>
      <AttachmentsPanel
        client={client}
        libraryId={libraryId}
        enabled={enabled}
        readable={readable}
        writable={writable}
        sourceId={sourceId}
        tick={tick}
        onBatch={onBatch}
        onOpenResource={onOpenResource}
        trackDownload={trackDownload}
      />
    </div>
  );
}
