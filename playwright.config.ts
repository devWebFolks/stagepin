import { defineConfig, devices } from '@playwright/test';

const E2E_DEV_TOKEN = 'e2e-dev-token';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @stagepin/api e2e:serve',
      url: 'http://localhost:8787/v1/comments',
      reuseExistingServer: false,
      timeout: 120_000,
      env: { E2E_DEV_TOKEN },
    },
    {
      command: 'pnpm --filter @stagepin/widget build && node e2e/serve.mjs',
      url: 'http://localhost:5174/plain/',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        STAGEPIN_API_URL: 'http://localhost:8787',
        STAGEPIN_DEV_TOKEN: E2E_DEV_TOKEN,
        STAGEPIN_SHADOW_MODE: 'open',
      },
    },
  ],
});
