export type { MaterialReadingPort } from '@scholoom/protocol/library';
export {
  type BasicLibraryInputs,
  type BasicLibraryOutputs,
  libraryAttachmentReadHandlers,
  libraryAttachmentReadOperations,
  libraryBasicHandlers,
  libraryBasicOperations,
  libraryGrantHandlers,
  libraryGrantOperations,
  libraryReadOperations,
  libraryRecordReadHandlers,
  libraryRecordReadOperations,
  libraryUpdateHandlers,
  libraryUpdateOperations,
  type UpdateLibraryInputs,
  type UpdateLibraryOutputs,
} from './basic-operations.js';
export { LiteratureCatalog } from './catalog.js';
export {
  MATERIAL_CHUNK,
  MATERIAL_LIMIT,
  type MaterialContent,
  MaterialFiles,
  type StoredMaterial,
} from './material-files.js';
