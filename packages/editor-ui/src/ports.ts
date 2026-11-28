import type {
  BusinessInputs,
  BusinessOutputs,
  CallArguments,
  WorkbenchChange,
} from '@scholoom/protocol';
import type { EditorInputs } from '@scholoom/protocol/editor';
import type { ResourceLocator, ResourcePort } from '@scholoom/protocol/resources';

type EditorMethod =
  | keyof EditorInputs
  | 'files.resource'
  | 'files.save'
  | 'files.transferStatus'
  | 'files.transferDecide'
  | 'files.watch'
  | 'files.unwatch';

export interface EditorClient {
  call<A extends CallArguments<BusinessInputs, EditorMethod>>(
    ...args: A
  ): Promise<BusinessOutputs[A[0]]>;
  getSnapshot(): { phase: string };
  subscribe(listener: () => void): () => void;
  subscribeChanges(listener: (change: WorkbenchChange) => void): () => void;
}

export interface EditorResourcePort extends ResourcePort {
  subscribe(listener: () => void): () => void;
}

export interface EditorFileTarget {
  projectId: string;
  path: string;
  fileId?: string;
  create?: boolean;
  openMode?: 'preview' | 'permanent';
}

export interface EditorTarget {
  locator: ResourceLocator;
  name: string;
  openMode?: 'preview' | 'permanent';
  focusOnOpen?: false;
  create?: boolean;
}
