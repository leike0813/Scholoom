import {
  reviewResponseFactory,
  reviewResponsePlanning,
} from '../../../apps/kernel/dist/research-graphs/review-response/index.js';
import { ExecutionGraphs } from '../../../packages/harness/dist/node.js';

export const description = reviewResponsePlanning;
export const graphs = new ExecutionGraphs([reviewResponseFactory]);
