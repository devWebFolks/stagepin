// Starts the API on Node with a fresh in-process Postgres (PGlite) and the dev seed,
// for local development, API tests and e2e. Magic links go to MAIL_LOG.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const apiDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const root = resolve(apiDir, '../..');
const port = process.env.API_PORT ?? '8787';
const mailLog = process.env.MAIL_LOG ?? resolve(apiDir, `.test/mail-${port}.log`);
const outfile = resolve(apiDir, `.test/server-${port}.mjs`);

mkdirSync(dirname(mailLog), { recursive: true });
writeFileSync(mailLog, '');
await build({
  entryPoints: [resolve(apiDir, 'src/runtime/node.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  logLevel: 'warning',
});

const child = spawn(process.execPath, [outfile], {
  cwd: apiDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    STAGEPIN_ROOT: root,
    API_PORT: port,
    MAIL_LOG: mailLog,
    API_URL: `http://localhost:${port}`,
    DASHBOARD_URL: process.env.DASHBOARD_URL ?? 'http://localhost:5173',
    // The sites of apps/sites, which e2e/serve-sites.mjs runs on this port.
    SITES_URL: process.env.SITES_URL ?? 'http://*.preview.localhost:5175',
    PLAN_EMAIL: 'plans@example.com',
    TEST_PLANS: '1',
    JWT_SECRET: 'test-secret-test-secret-test-secret-0123456789',
    CRON_SECRET: 'test-cron-secret',
    RESEND_API_KEY: '',
    // The test files share one database and together send more than a day's worth.
    NOTICES_PER_DAY: '1000',
    // Shared test login used by test/password-login.test.ts.
    TEST_LOGIN_EMAIL: 'Team@Example.com',
    TEST_LOGIN_PASSWORD: 'correct horse battery staple',
    // Fake Google used by test/google-login.test.ts (the test starts it on this port).
    GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-google-secret',
    GOOGLE_AUTH_URL: 'http://localhost:8799/auth',
    GOOGLE_TOKEN_URL: 'http://localhost:8799/token',
    // Fake Slack used by test/slack-connect.test.ts and e2e/slack.spec.ts (they start it on this port).
    SLACK_CLIENT_ID: 'test-slack-client',
    SLACK_CLIENT_SECRET: 'test-slack-secret',
    SLACK_AUTH_URL: 'http://localhost:8798/authorize',
    SLACK_TOKEN_URL: 'http://localhost:8798/token',
    SLACK_HOOKS_ORIGIN: 'http://localhost:8798',
    // Fake Google Drive and Groq used by test/recordings.test.ts and e2e/recording.spec.ts (they start it on this port).
    DRIVE_FAKE_URL: 'http://localhost:8796',
    GROQ_API_KEY: 'test-groq-key',
    GROQ_API_URL: 'http://localhost:8796/groq',
    // Fake Vimeo used by test/recordings.test.ts and e2e/recording.spec.ts (they start it on this port).
    VIMEO_CLIENT_ID: 'test-vimeo-client',
    VIMEO_CLIENT_SECRET: 'test-vimeo-secret',
    VIMEO_API_URL: 'http://localhost:8797',
  },
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
