import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const API = 'http://localhost:8787';
const DASHBOARD = 'http://localhost:5173';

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
      // Fresh in-process Postgres (PGlite) with the dev seed; magic links go to apps/api/.test/mail-8787.log.
      command: 'pnpm --filter @stagepin/api e2e:serve',
      url: `${API}/v1/comments`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { API_PORT: '8787', DASHBOARD_URL: DASHBOARD },
    },
    {
      command: 'pnpm --filter @stagepin/dashboard dev',
      url: DASHBOARD,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_API_URL: API, VITE_WIDGET_URL: 'http://localhost:5174/review.js' },
    },
    {
      command: 'pnpm --filter @stagepin/widget --filter @stagepin/extension build && node e2e/serve.mjs',
      url: 'http://localhost:5174/plain/',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        STAGEPIN_API_URL: API,
        STAGEPIN_DASHBOARD_URL: DASHBOARD,
        STAGEPIN_SHADOW_MODE: 'open',
        // The extension under test: apart from dist/, and with access to the fixtures given at install.
        STAGEPIN_EXT_OUTDIR: resolve('apps/extension/.test'),
        STAGEPIN_EXT_GRANT: '*://localhost/*',
      },
    },
    {
      // Sites uploaded as a .zip. No page answers without a name in front, so it waits for the port alone.
      command: 'node e2e/serve-sites.mjs',
      port: 5175,
      reuseExistingServer: false,
      env: { STAGEPIN_API_URL: API },
    },
  ],
});
