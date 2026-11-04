import { literatureAnalysis, literatureAnalysisFactory } from './literature-analysis.js';
import {
  projectLiteratureSynthesis,
  projectLiteratureSynthesisFactory,
} from './project-literature-synthesis.js';

export const researchGraphs = [projectLiteratureSynthesis, literatureAnalysis];
export const researchGraphFactories = [
  projectLiteratureSynthesisFactory,
  literatureAnalysisFactory,
];
