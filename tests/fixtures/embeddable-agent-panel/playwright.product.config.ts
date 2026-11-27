import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import base from '../../../playwright.ui.config.js';

export default defineConfig<{ uiHost: 'browser' | 'electron' }>({
  ...base,
  testDir: '../../ui',
  testMatch: [
    'workbench',
    'conversation',
    'harness',
    'context-bridge',
    'task-graph-launch',
    'agent-delegation',
  ].map((name) => `${name}.spec.ts`),
  grep: /agent panel expands|streaming Markdown|late send failure|transport reconnect|busy conversation|annotated project text|accepted annotation|late send receipt|natural request hands off|without a selected session|Markdown reading|opens its saved report/,
  globalTeardown: '../../ui/teardown.ts',
  outputDir:
    process.env.SCHOOLOOM_AGENT_UI_RESULTS ??
    '../../../test-results/embeddable-agent-panel-product',
  webServer: {
    ...(!Array.isArray(base.webServer) ? base.webServer : undefined),
    cwd: resolve(import.meta.dirname, '../../..'),
    command: 'node tests/fixtures/report-product/server.mjs',
  },
});
