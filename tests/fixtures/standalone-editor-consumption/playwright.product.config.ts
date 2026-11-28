import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import base from '../../../playwright.ui.config.js';

export default defineConfig({
  ...base,
  testDir: '../../ui',
  testMatch: [
    'writing-editor',
    'writing-editor-recovery',
    'writing-editor-pdf',
    'file-workbench',
    'resource-opening',
    'harness',
  ].map((name) => `${name}.spec.ts`),
  globalTeardown: '../../ui/teardown.ts',
  outputDir: process.env.SCHOOLOOM_EDITOR_PRODUCT_RESULTS ?? '../../../test-results/editor-product',
  webServer: {
    ...(!Array.isArray(base.webServer) ? base.webServer : undefined),
    cwd: resolve(import.meta.dirname, '../../..'),
    command: 'node tests/fixtures/report-product/server.mjs',
  },
});
