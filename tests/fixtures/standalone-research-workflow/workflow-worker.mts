import { ExecutionGraphs, startExecutionWorker } from '@scholoom/harness/worker';
import { anthropicAdapter } from '@scholoom/models/execution';
import { literatureAnalysisFactory } from '@scholoom/research-workflows';

startExecutionWorker(new ExecutionGraphs([literatureAnalysisFactory]), {
  anthropic: anthropicAdapter,
});
