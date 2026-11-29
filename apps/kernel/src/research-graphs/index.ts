import { literatureAnalysis, literatureAnalysisFactory } from '@scholoom/research-workflows';
import {
  createSynthesisFactory,
  projectLiteratureSynthesis,
  projectLiteratureSynthesisFactory,
} from './project-literature-synthesis.js';
import { reviewResponseFactory, reviewResponsePlanning } from './review-response/index.js';
import { reviewWaitSchema, synthesisEvidenceReview } from './synthesis-evidence-review.js';

export const reviewedProjectLiteratureSynthesis = {
  ...projectLiteratureSynthesis,
  definition: {
    ...projectLiteratureSynthesis.definition,
    version: '2',
    stateFormatVersion: '2',
    waitSchemas: {
      ...projectLiteratureSynthesis.definition.waitSchemas,
      evidenceSelection: reviewWaitSchema,
    },
  },
  name: '项目定向文献综合（证据审核）',
  description: '实际取材后由用户审核证据并确认纳入材料，再继续综合，保存审核快照、报告与过程。',
  delivery: {
    roles: ['report', 'process', 'evidence-review', 'evidence-selection'],
    inputReadMode: 'content-ranges' as const,
  },
};
export const researchGraphs = [
  reviewedProjectLiteratureSynthesis,
  projectLiteratureSynthesis,
  literatureAnalysis,
  reviewResponsePlanning,
];
export const researchGraphFactories = [
  createSynthesisFactory(reviewedProjectLiteratureSynthesis, synthesisEvidenceReview),
  projectLiteratureSynthesisFactory,
  literatureAnalysisFactory,
  reviewResponseFactory,
];
