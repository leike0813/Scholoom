import { restoreReportDraft as restore } from '@scholoom/editor-ui/reports';
import { reportStorage } from './report-drafts.js';

/** The desktop draft store is bound here so existing callers keep one storage contract. */
export const restoreReportDraft = (options: Omit<Parameters<typeof restore>[0], 'storage'>) =>
  restore({ ...options, storage: reportStorage });
