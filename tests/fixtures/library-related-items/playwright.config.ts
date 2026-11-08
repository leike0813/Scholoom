import config from '../library-attachment-details/playwright.config.js';

export default { ...config, testMatch: ['library-related-items.spec.ts', 'library.spec.ts'] };
