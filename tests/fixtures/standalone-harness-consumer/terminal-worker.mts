import { startExecutionWorker } from '@scholoom/harness/worker';
import { anthropicAdapter } from '@scholoom/models/execution';

startExecutionWorker(undefined, { anthropic: anthropicAdapter });
