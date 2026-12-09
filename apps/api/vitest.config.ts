import { defineConfig } from 'vitest/config';

// Black-box API tests: globalSetup starts `wrangler dev` on a fresh local D1.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
