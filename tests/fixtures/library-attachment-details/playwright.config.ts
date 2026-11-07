import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../library-citation-formats/playwright.config.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));

export default {
  ...config,
  use: { ...config.use, actionTimeout: 15000 },
  testMatch: 'attachments.spec.ts',
  outputDir:
    process.env.SCHOOLOOM_UI_OUTPUT_DIR ?? join(root, 'test-results/library-attachment-details'),
};
