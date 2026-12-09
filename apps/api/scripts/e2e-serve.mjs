// Starts the API on a fresh local D1 database with the dev seed, for e2e and API tests.
// Magic-link emails (logged in development) are appended to MAIL_LOG so tests can read them.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const port = process.env.API_PORT ?? '8787';
const persist = process.env.D1_PERSIST ?? `.wrangler/test-${port}`;
const mailLog = process.env.MAIL_LOG ?? `${persist}-mail.log`;
const dashboard = process.env.DASHBOARD_URL ?? 'http://localhost:5173';
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const wrangler = (args) => execFileSync('pnpm', ['exec', 'wrangler', ...args], { stdio: 'inherit', env });

rmSync(persist, { recursive: true, force: true });
mkdirSync(dirname(mailLog), { recursive: true });
writeFileSync(mailLog, '');
wrangler(['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', persist]);
wrangler(['d1', 'execute', 'DB', '--local', '--persist-to', persist, '--file', 'seed/dev.sql']);

const child = spawn(
  'pnpm',
  [
    'exec', 'wrangler', 'dev',
    '--port', port,
    '--persist-to', persist,
    '--var', `API_URL:http://localhost:${port}`,
    '--var', `DASHBOARD_URL:${dashboard}`,
    '--var', 'JWT_SECRET:test-secret-test-secret-test-secret-0123456789',
    '--var', 'RESEND_API_KEY:',
    // Exposes /__scheduled so tests can trigger the daily cron.
    '--test-scheduled',
  ],
  { stdio: ['ignore', 'pipe', 'pipe'], env },
);
const tee = (stream, out) =>
  stream.on('data', (chunk) => {
    out.write(chunk);
    for (const line of chunk.toString().split('\n')) {
      if (line.includes('[mail]')) appendFileSync(mailLog, `${line.trim()}\n`);
    }
  });
tee(child.stdout, process.stdout);
tee(child.stderr, process.stderr);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
