import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
process.env.SCHOOLOOM_UI_PORT ??= '6391';
const port = process.env.SCHOOLOOM_UI_PORT;
process.env.SCHOOLOOM_UI_DATA_DIR ??= mkdtempSync(join(tmpdir(), 'scholoom-trash-ui-'));
const origin = `http://127.0.0.1:${port}`;

export default defineConfig<{ uiHost: 'browser' | 'electron' }>({
  testDir: join(root, 'tests/ui'),
  testMatch: 'library-trash.spec.ts',
  outputDir: join(root, 'test-results/trash-ui'),
  timeout: 60_000,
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
      SCHOOLOOM_UI_PORT: port,
      SCHOOLOOM_DATA_DIR: process.env.SCHOOLOOM_UI_DATA_DIR,
      SCHOOLOOM_NODE_EXECUTABLE: process.execPath,
    },
  },
});
