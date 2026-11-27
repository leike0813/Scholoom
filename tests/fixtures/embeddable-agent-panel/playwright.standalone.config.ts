import { defineConfig } from '@playwright/test';
import base from '../../../playwright.config.js';

export default defineConfig<{ uiHost: 'browser' | 'electron' }>({
  ...base,
  testDir: '.',
  testMatch: 'standalone.spec.ts',
  outputDir:
    process.env.SCHOOLOOM_AGENT_UI_RESULTS ??
    '../../../test-results/embeddable-agent-panel-standalone',
  projects: [
    { name: 'browser', use: { uiHost: 'browser' } },
    { name: 'electron', use: { uiHost: 'electron' } },
  ],
});
