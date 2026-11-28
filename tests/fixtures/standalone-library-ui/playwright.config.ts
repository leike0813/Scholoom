import { defineConfig } from '@playwright/test';

export default defineConfig<{ host: 'browser' | 'electron' }>({
  testDir: '.',
  testMatch: 'consumer.spec.ts',
  ...(process.env.SCHOOLOOM_LIBRARY_EDITOR_INTEGRATION === '1'
    ? { grep: /@integration/ }
    : { grepInvert: /@integration/ }),
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  outputDir: process.env.SCHOOLOOM_LIBRARY_UI_RESULTS ?? '/tmp/scholoom-library-ui-results',
  reporter: 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'browser', use: { host: 'browser' } },
    { name: 'electron', use: { host: 'electron' } },
  ],
});
