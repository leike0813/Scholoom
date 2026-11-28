import { createEditorDocuments } from '@scholoom/editor-ui';
import { readDraft, writeDraft } from './drafts';

export const fileDocument = createEditorDocuments({ read: readDraft, write: writeDraft });
