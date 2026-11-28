import type {
  BusinessInputs,
  BusinessOutputs,
  CallArguments,
  WorkbenchChange,
} from '@scholoom/protocol';
import type { ErrorInfo } from '@scholoom/protocol/core';
import type { EditorInputs } from '@scholoom/protocol/editor';
import type { ReportBridgeMessage, ReportSnapshot } from '@scholoom/protocol/reports';

/**
 * Connection methods the report slice calls. The editor and file methods keep this
 * port assignable to the shared EditorClient that useFileWatch consumes.
 */
export type ReportMethod =
  | keyof EditorInputs
  | 'files.resource'
  | 'files.save'
  | 'files.transferStatus'
  | 'files.transferDecide'
  | 'files.watch'
  | 'files.unwatch'
  | 'resources.describe'
  | 'resources.report'
  | 'resources.reportExchange'
  | 'resources.reportGet'
  | 'resources.reportOpen'
  | 'resources.reportRead'
  | 'resources.reportStop'
  | 'resources.reportVersion';

/** Narrow structural view of the host connection; no kernel client type is required. */
export interface ReportClient {
  call<A extends CallArguments<BusinessInputs, ReportMethod>>(
    ...args: A
  ): Promise<BusinessOutputs[A[0]]>;
  getSnapshot(): {
    phase: string;
    status?: { dataDirectory?: string; instanceId?: string } | undefined;
    error?: ErrorInfo | undefined;
  };
  subscribe(listener: () => void): () => void;
  subscribeChanges(listener: (change: WorkbenchChange) => void): () => void;
}

/**
 * Host draft storage. The host owns the key derivation so saved report versions
 * keep the exact keys earlier product versions wrote.
 */
export interface ReportDraftStorage {
  key(...parts: readonly string[]): string;
  read(key: string): string;
  write(key: string, text: string): boolean;
  subscribe(key: string, listener: () => void): () => void;
}

export type ReportSelectionReply = Extract<ReportBridgeMessage, { type: 'queued' | 'error' }>;

export interface ReportContributionOptions {
  snapshot: ReportSnapshot;
  viewId: string;
  generation: number;
  basis: string;
}

/** Product contribution bound to one verified page and receiver incarnation. */
export interface ReportContribution {
  dispose(): void;
  receive(message: unknown): ReportSelectionReply;
}

export type ReportContributionFactory = (options: ReportContributionOptions) => ReportContribution;
