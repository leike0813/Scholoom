// Fixture workers bind the same host-owned provider adapter as the product worker.
import { anthropicAdapter } from '../../packages/models/dist/execution.js';

export const modelAdapters = { anthropic: anthropicAdapter };
