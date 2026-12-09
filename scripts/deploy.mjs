// Production deploy: builds review.js and the dashboard for one origin, then deploys the
// API Worker with them as static assets and applies D1 migrations.
// Usage: STAGEPIN_ORIGIN=https://stagepin.<subdomain>.workers.dev \
//        SUPABASE_URL=https://<ref>.supabase.co pnpm deploy:prod
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const origin = process.env.STAGEPIN_ORIGIN?.replace(/\/$/, '');
if (!origin || !/^https:\/\//.test(origin)) {
  console.error('Set STAGEPIN_ORIGIN to the https origin the Worker is served from.');
  process.exit(1);
}

const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
if (!supabaseUrl) {
  console.error('Set SUPABASE_URL to the Supabase project URL used for screenshots.');
  process.exit(1);
}

const run = (cmd, cwd, env = {}) => execSync(cmd, { cwd: join(root, cwd), stdio: 'inherit', env: { ...process.env, ...env } });

run('node build.mjs', 'apps/widget', {
  STAGEPIN_API_URL: origin,
  STAGEPIN_DASHBOARD_URL: origin,
  STAGEPIN_SHADOW_MODE: 'closed',
  STAGEPIN_SCREENSHOT_SPIKE: '0',
});
// Empty API URL: the dashboard calls /v1 on its own origin.
run('pnpm build', 'apps/dashboard', { VITE_API_URL: '', VITE_WIDGET_URL: `${origin}/review.js` });

const publicDir = join(root, 'apps/api/public');
rmSync(publicDir, { recursive: true, force: true });
mkdirSync(publicDir, { recursive: true });
cpSync(join(root, 'apps/dashboard/dist'), publicDir, { recursive: true });
cpSync(join(root, 'apps/widget/dist/review.js'), join(publicDir, 'review.js'));

run('pnpm exec wrangler d1 migrations apply DB --remote --env production', 'apps/api', { CI: '1' });
run(`pnpm exec wrangler deploy --env production --var API_URL:${origin} --var DASHBOARD_URL:${origin} --var SUPABASE_URL:${supabaseUrl}`, 'apps/api');
console.log(`\nDeployed: ${origin}`);
