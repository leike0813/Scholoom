import { startExecutionWorker } from '@scholoom/harness/worker';
import { anthropicAdapter } from '@scholoom/models/execution';
import { executionGraphs } from './execution-graphs.js';

startExecutionWorker(executionGraphs, { anthropic: anthropicAdapter });
