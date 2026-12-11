// Deploys the API to Supabase: database migrations, then the `api` Edge Function.
// Run `npx supabase login` and `npx supabase link --project-ref <ref>` once before.
//
//   pnpm deploy:api                     # migrations + function
//   pnpm deploy:api --init-secrets      # also generates the JWT and cron secrets
//
// --init-secrets needs PINDROP_DASHBOARD_URL (the GitHub Pages URL). It also stores the
// cron secret and the API URL in the GitHub repository, without printing the secret.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts });
const supabase = (...args) => run('npx', ['--yes', 'supabase', ...args]);

let ref;
try {
  ref = readFileSync(join(root, 'supabase/.temp/project-ref'), 'utf8').trim();
} catch {
  console.error('Not linked. Run: npx supabase link --project-ref <ref>');
  process.exit(1);
}
const apiUrl = `https://${ref}.supabase.co/functions/v1/api`;

if (process.argv.includes('--init-secrets')) {
  const dashboardUrl = process.env.PINDROP_DASHBOARD_URL?.replace(/\/$/, '');
  if (!dashboardUrl) {
    console.error('Set PINDROP_DASHBOARD_URL, e.g. https://<user>.github.io/pindrop');
    process.exit(1);
  }
  const cronSecret = randomBytes(32).toString('base64url');
  // Values go through a temporary env file read by the CLI, never through argv or the log.
  const envFile = join(root, 'supabase/.temp/secrets.env');
  writeFileSync(
    envFile,
    [
      `PINDROP_API_URL=${apiUrl}`,
      `PINDROP_DASHBOARD_URL=${dashboardUrl}`,
      `PINDROP_JWT_SECRET=${randomBytes(48).toString('base64url')}`,
      `PINDROP_CRON_SECRET=${cronSecret}`,
    ].join('\n'),
    { mode: 0o600 },
  );
  try {
    supabase('secrets', 'set', '--env-file', envFile, '--yes');
  } finally {
    rmSync(envFile, { force: true });
  }
  run('gh', ['secret', 'set', 'PINDROP_CRON_SECRET'], { input: cronSecret, stdio: ['pipe', 'inherit', 'inherit'] });
  run('gh', ['variable', 'set', 'PINDROP_API_URL', '--body', apiUrl]);
}

run('pnpm', ['--filter', '@pindrop/api', 'build']);
supabase('db', 'push', '--remote', '--include-all', '--yes');
supabase('functions', 'deploy', 'api', '--use-api', '--no-verify-jwt', '--yes');
console.log(`\nAPI: ${apiUrl}`);
