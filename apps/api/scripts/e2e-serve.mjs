// Starts the API for Playwright on a fresh local D1 database with the dev seed.
import { execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

const persist = '.wrangler/e2e';
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const wrangler = (args, opts = {}) => execFileSync('pnpm', ['exec', 'wrangler', ...args], { stdio: 'inherit', env, ...opts });

rmSync(persist, { recursive: true, force: true });
wrangler(['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', persist]);
wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--file', 'seed/dev.sql']);

const child = spawn(
  'pnpm',
  [
    'exec', 'wrangler', 'dev',
    '--port', process.env.API_PORT ?? '8787',
    '--persist-to', persist,
    '--var', `DEV_TOKEN:${process.env.E2E_DEV_TOKEN ?? 'e2e-dev-token'}`,
    '--var', 'DEV_TOKEN_USER_ID:00000000-0000-4000-8000-000000000001',
  ],
  { stdio: 'inherit', env },
);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
