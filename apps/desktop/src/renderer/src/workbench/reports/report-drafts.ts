import {
  createReportDrafts as create,
  hasReportDraft as has,
  type ReportDraftEntryIdentity,
  type ReportDraftIdentity,
  type ReportDraftStorage,
  reportSavedVersions as versions,
} from '@scholoom/editor-ui/reports';
import { draftKey, readDraft, subscribeDraft, writeDraft } from '../drafts.js';

/** The desktop draft namespace; report keys keep the exact keys earlier versions wrote. */
export const reportStorage: ReportDraftStorage = {
  key: draftKey,
  read: readDraft,
  write: writeDraft,
  subscribe: subscribeDraft,
};

export const createReportDrafts = (identity: ReportDraftIdentity) =>
  create(identity, reportStorage);
export const reportSavedVersions = (identity: ReportDraftEntryIdentity) =>
  versions(identity, reportStorage);
export const hasReportDraft = (identity: ReportDraftEntryIdentity) => has(identity, reportStorage);
export type {
  ReportDraftApproval,
  ReportDraftEntryIdentity,
  ReportDraftIdentity,
  ReportDraftRestore,
  ReportDraftState,
} from '@scholoom/editor-ui/reports';
