import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const root = fileURLToPath(new URL('../../../', import.meta.url));
process.env.SCHOOLOOM_UI_PORT ??= '6393';
process.env.SCHOOLOOM_UI_TMPDIR ??= mkdtempSync(join(tmpdir(), 'scholoom-citation-ui-tmp-'));
process.env.TMPDIR = process.env.SCHOOLOOM_UI_TMPDIR;
mkdirSync(process.env.TMPDIR, { recursive: true });
process.env.SCHOOLOOM_UI_DATA_DIR ??= mkdtempSync(join(process.env.TMPDIR, 'data-'));
const port = process.env.SCHOOLOOM_UI_PORT;
const origin = `http://127.0.0.1:${port}`;

export default defineConfig<{ uiHost: 'browser' | 'electron' }>({
  testDir: join(root, 'tests/ui'),
  testMatch: 'library-citation-formats.spec.ts',
  outputDir:
    process.env.SCHOOLOOM_UI_OUTPUT_DIR ?? join(root, 'test-results/library-citation-formats'),
  timeout: 180_000,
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
      TMPDIR: process.env.TMPDIR,
    },
  },
});
