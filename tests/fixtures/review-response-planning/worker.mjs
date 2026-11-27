import { startExecutionWorker } from '../../../packages/harness/dist/node.js';
import { modelAdapters } from '../model-adapter.mjs';
import { graphs } from './registry.mjs';

startExecutionWorker(graphs, modelAdapters);
