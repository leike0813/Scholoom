import config from '../library-citation-formats/playwright.config.js';

export default {
  ...config,
  use: { ...config.use, actionTimeout: 15_000 },
  testMatch: 'library-search.spec.ts',
  outputDir: process.env.SCHOOLOOM_UI_OUTPUT_DIR ?? 'test-results/library-search',
};
