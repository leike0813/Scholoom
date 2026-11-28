export type { MaterialReadingPort } from '@scholoom/protocol/library';
export {
  type BasicLibraryInputs,
  type BasicLibraryOutputs,
  libraryBasicHandlers,
  libraryBasicOperations,
  libraryGrantHandlers,
  libraryGrantOperations,
  libraryReadOperations,
  type UpdateLibraryInputs,
  type UpdateLibraryOutputs,
  libraryUpdateHandlers,
  libraryUpdateOperations,
} from './basic-operations.js';
export { LiteratureCatalog } from './catalog.js';
export {
  MATERIAL_CHUNK,
  MATERIAL_LIMIT,
  type MaterialContent,
  MaterialFiles,
  type StoredMaterial,
} from './material-files.js';
