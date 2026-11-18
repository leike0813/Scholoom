import { startExecutionWorker } from '../../../packages/harness/dist/node.js';
import { graphs } from './registry.mjs';

startExecutionWorker(graphs);
