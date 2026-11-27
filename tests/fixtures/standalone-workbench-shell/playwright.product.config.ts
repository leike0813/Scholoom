import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import base from '../../../playwright.ui.config.js';

export default defineConfig({
  ...base,
  testDir: '../../ui',
  testMatch: [
    'workbench',
    'statusbar',
    'file-workbench',
    'resource-opening',
    'agent-delegation',
    'context-bridge',
  ].map((name) => `${name}.spec.ts`),
  grep: /agent panel expands|panes collapse|resizes by dragging|status bar|pending file save|resident project sessions|project documents and library text|opens its saved report|annotated project text/,
  globalTeardown: '../../ui/teardown.ts',
  outputDir:
    process.env.SCHOOLOOM_SHELL_PRODUCT_RESULTS ?? '../../../test-results/standalone-shell-product',
  webServer: {
    ...(!Array.isArray(base.webServer) ? base.webServer : undefined),
    cwd: resolve(import.meta.dirname, '../../..'),
    command: 'node tests/fixtures/report-product/server.mjs',
  },
});
