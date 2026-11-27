import { defineConfig } from '@playwright/test';
import base from '../../../playwright.config.js';

export default defineConfig<{ uiHost: 'browser' | 'electron' }>({
  ...base,
  testDir: '.',
  testMatch: 'shell.spec.ts',
  outputDir:
    process.env.SCHOOLOOM_SHELL_RESULTS ?? '../../../test-results/standalone-workbench-shell',
  projects: [
    { name: 'browser', use: { uiHost: 'browser' } },
    { name: 'electron', use: { uiHost: 'electron' } },
  ],
});
