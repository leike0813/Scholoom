import type {
  ResearchAttempt,
  ResearchGraphCall,
  ResearchInputs,
} from '@scholoom/protocol/research';
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
export type AnalysisSelection = {
  kind: 'analysis-acceptance';
  projectId: string;
  restoredFromProjectId?: string;
  selection: Omit<ResearchInputs['research.acceptAnalysis'], 'sessionId'>;
  publicationAttempted: boolean;
};
export const attempts = sqliteTable('research_attempts', {
  id: text().primaryKey(),
  value: text({ mode: 'json' })
    .$type<ResearchAttempt | ResearchGraphCall | AnalysisSelection>()
    .notNull(),
});
export const isMaterialAttempt = (
  value: ResearchAttempt | ResearchGraphCall | AnalysisSelection,
): value is ResearchAttempt => !('kind' in value);
