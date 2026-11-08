import config from '../library-attachment-details/playwright.config.js';

export default {
  ...config,
  testMatch: ['library-unfiled.spec.ts', 'library-search.spec.ts', 'library-related-items.spec.ts'],
};
