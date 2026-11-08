import config from '../library-attachment-details/playwright.config.js';

export default {
  ...config,
  testMatch: ['attachments.spec.ts', 'library-fulltext.spec.ts'],
};
