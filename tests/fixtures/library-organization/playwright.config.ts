import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../library-citation-formats/playwright.config.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
export default {
  ...config,
  use: { ...config.use, actionTimeout: 15000 },
  testMatch: ['library-organization.spec.ts', 'library.spec.ts'],
  grep: /批量整理|集合结构编辑|library selection, collection navigation|library object drafts and selection survive organization/,
  outputDir: process.env.SCHOOLOOM_UI_OUTPUT_DIR ?? join(root, 'test-results/library-organization'),
};
