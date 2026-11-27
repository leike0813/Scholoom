import { ChatAnthropic } from '../../../apps/kernel/node_modules/@langchain/anthropic/dist/chat_models.js';
import { startExecutionWorker } from '../../../packages/harness/dist/execution-driver.js';
import { modelAdapters } from '../model-adapter.mjs';

// A small model window exercises the real default middleware without a production test flag.
Object.defineProperty(ChatAnthropic.prototype, 'profile', {
  configurable: true,
  get: () => ({ maxInputTokens: 4000 }),
});
startExecutionWorker(undefined, modelAdapters);
