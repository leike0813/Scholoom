import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const port = 6393;
process.env.SCHOOLOOM_UI_PORT = String(port);
process.env.SCHOOLOOM_UI_DATA_DIR ??= mkdtempSync(join(tmpdir(), 'scholoom-literature-ui-'));
const origin = `http://127.0.0.1:${port}`;

export default defineConfig<{ uiHost: 'browser' | 'electron' }>({
  testDir: join(root, 'tests/ui'),
  testMatch: 'literature-analysis.spec.ts',
  outputDir: join(root, 'test-results/literature-ui'),
  timeout: 120_000,
  workers: 1,
  globalTeardown: join(root, 'tests/ui/teardown.ts'),
  use: { baseURL: origin, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'ui-browser', use: { uiHost: 'browser' } },
    { name: 'ui-electron', use: { uiHost: 'electron' } },
  ],
  webServer: {
    command: 'node tests/fixtures/report-product/server.mjs',
    cwd: root,
    url: origin,
    reuseExistingServer: false,
    env: {
      SCHOOLOOM_UI_PORT: String(port),
      SCHOOLOOM_DATA_DIR: process.env.SCHOOLOOM_UI_DATA_DIR,
      SCHOOLOOM_NODE_EXECUTABLE: process.execPath,
    },
  },
});
