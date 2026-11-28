import { type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type LibraryInputs,
  type LibraryOutputs,
  libraryOperations,
} from '@scholoom/protocol/library';
import type { LiteratureCatalog } from './catalog.js';

export const libraryReadOperations = {
  'library.status': libraryOperations['library.status'],
  'library.list': libraryOperations['library.list'],
  'library.get': libraryOperations['library.get'],
  'library.batch': libraryOperations['library.batch'],
  'library.attachments': libraryOperations['library.attachments'],
  'library.readAttachment': libraryOperations['library.readAttachment'],
} as const;

export const libraryBasicOperations = {
  ...libraryReadOperations,
  'library.ingest': libraryOperations['library.ingest'],
  'library.importFiles': libraryOperations['library.importFiles'],
} as const;

export const libraryGrantOperations = {
  'library.grant': libraryOperations['library.grant'],
} as const;

export const libraryUpdateOperations = {
  'library.update': libraryOperations['library.update'],
} as const;

type BasicMethod = keyof typeof libraryBasicOperations | keyof typeof libraryGrantOperations;
export interface BasicLibraryInputs extends Pick<LibraryInputs, BasicMethod> {}
export interface BasicLibraryOutputs extends Pick<LibraryOutputs, BasicMethod> {}

export interface UpdateLibraryInputs extends Pick<LibraryInputs, 'library.update'> {}
export interface UpdateLibraryOutputs extends Pick<LibraryOutputs, 'library.update'> {}

type LibraryHandlers<M extends keyof LibraryInputs> = {
  [K in M]: (
    input: LibraryInputs[K],
    context: CallContext,
  ) => LibraryOutputs[K] | Promise<LibraryOutputs[K]>;
};

type IngestOptions = {
  formatPort?: (context: CallContext) => Parameters<LiteratureCatalog['ingestFormatted']>[1];
  authorizeIngest?: (context: CallContext) => (() => void) | undefined;
};

export function libraryBasicHandlers(
  catalog: LiteratureCatalog,
  options: IngestOptions = {},
): LibraryHandlers<keyof typeof libraryBasicOperations> {
  return {
    'library.status': () => catalog.status(),
    'library.list': (input) => catalog.list(input),
    'library.get': ({ sourceId }) => catalog.get(sourceId),
    'library.batch': (input) => catalog.batch(input),
    'library.attachments': (input) => catalog.attachments(input),
    'library.readAttachment': (input) => catalog.readAttachment(input),
    'library.ingest': (input, context) => {
      const authorize = options.authorizeIngest?.(context);
      if (context.principal.kind !== 'human' && !authorize)
        throw new OperationError('permissionDenied', '题录摄取需要人工身份或宿主授权。');
      return catalog.ingestFormatted(input, options.formatPort?.(context), authorize);
    },
    'library.importFiles': (input, context) => {
      if (context.principal.kind !== 'human')
        throw new OperationError('permissionDenied', '本地附件摄取需要人工身份。');
      return catalog.importFiles(input);
    },
  };
}

export function libraryGrantHandlers(
  catalog: LiteratureCatalog,
): LibraryHandlers<keyof typeof libraryGrantOperations> {
  return {
    'library.grant': (input, context) => {
      if (context.principal.kind !== 'human')
        throw new OperationError('permissionDenied', '库授权需要人工管理身份。');
      return catalog.grant(input);
    },
  };
}

export function libraryUpdateHandlers(
  catalog: LiteratureCatalog,
): LibraryHandlers<keyof typeof libraryUpdateOperations> {
  return {
    'library.update': (input) => catalog.update(input),
  };
}
