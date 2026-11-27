import { startExecutionWorker } from '../../../packages/harness/dist/node.js';
import { modelAdapters } from '../model-adapter.mjs';
import { graphs } from './graphs.mjs';

startExecutionWorker(graphs, modelAdapters);
