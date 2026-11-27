import { defineConfig } from '@playwright/test';
import base from '../../../playwright.config.js';

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: 'panel.spec.ts',
  outputDir:
    process.env.SCHOOLOOM_AGENT_UI_RESULTS ?? '../../../test-results/embeddable-agent-panel',
});
