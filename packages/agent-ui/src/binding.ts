import type { Message, Run } from '@scholoom/protocol/harness';
import type { Artifact } from '@scholoom/protocol/projects';
import type { ResourceDescriptor } from '@scholoom/protocol/resources';

export interface AgentDraft {
  read(): string;
  version(): number;
  write(text: string): void;
  subscribe(listener: () => void): () => void;
}

/** A selection and its data/actions must be supplied together by the authorized host. */
export interface AgentPanelBinding {
  /** Includes the host/configuration, work domain and session identity. */
  key: string;
  sessionId: string;
  draft: AgentDraft;
  messages: readonly Message[];
  artifacts?: readonly Artifact[] | undefined;
  run?: Run | undefined;
  connection?: string | undefined;
  inputDisabled?: boolean | undefined;
  /** Resolves after acceptance, rejects on failure or an unknown outcome. The host owns retry. */
  send?: ((text: string) => Promise<void>) | undefined;
  sendWithoutText?: (() => Promise<void>) | undefined;
  /** Bound to the execution shown in this snapshot. */
  cancel?: (() => Promise<void>) | undefined;
  loadEarlier?: (() => Promise<void>) | undefined;
  openResult?: ((result: AgentResult) => Promise<void>) | undefined;
}

export type AgentResult =
  | { kind: 'resource'; resource: ResourceDescriptor; role?: string | undefined }
  | { kind: 'artifact'; artifact: Artifact };
