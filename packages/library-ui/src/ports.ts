import type { LibraryInputs, LibraryOutputs } from '@scholoom/protocol/library';

type Operations<Method extends keyof LibraryInputs> = {
  [Name in Method]: (input: LibraryInputs[Name]) => Promise<LibraryOutputs[Name]>;
};

export type LibraryReads = Operations<
  | 'library.status'
  | 'library.list'
  | 'library.get'
  | 'library.batch'
  | 'library.attachments'
  | 'library.readAttachment'
>;

export type LibraryWrites = Operations<'library.ingest' | 'library.update' | 'library.importFiles'>;

/** Keep each channel bound to one library. Replace it when the host switches libraries. */
export interface LibraryChannel {
  readonly reads: LibraryReads;
  readonly writes?: Partial<LibraryWrites>;
  subscribe(listener: () => void): () => void;
}
