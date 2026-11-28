import type { LibraryAttachment } from '@scholoom/protocol/library';
import type { ResourceRef } from '@scholoom/protocol/resources';

export interface LibraryAttachmentTarget {
  locator: Extract<ResourceRef, { source: 'library' }>;
  name: string;
  originalName: string;
}

export function attachmentResource(attachment: LibraryAttachment): LibraryAttachmentTarget {
  return {
    locator: {
      source: 'library',
      ...(attachment.libraryId ? { libraryId: attachment.libraryId } : {}),
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
    },
    name: attachment.name,
    originalName: attachment.originalName,
  };
}
