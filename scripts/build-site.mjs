// Builds everything that is served as files into site/: the dashboard, review.js with the
// parts it loads on demand, and the Chrome extension zip. Vercel runs it on every push
// (vercel.json); GitHub Pages runs it too (.github/workflows/pages.yml).
//
//   STAGEPIN_API_URL        the API, required
//   STAGEPIN_API_REGION     the database's region: the API runs next to it. "auto" lets
//                           Supabase choose, for example while that region is down
//   STAGEPIN_DASHBOARD_URL  where this build is served; on Vercel, the project's main domain
//   STAGEPIN_MOVED          "1" builds the copy for the old address: the same files, but its
//                           pages send people to STAGEPIN_DASHBOARD_URL
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const site = join(root, 'site');
const { env } = process;

const apiUrl = env.STAGEPIN_API_URL?.replace(/\/$/, '');
const mainDomain = env.VERCEL_PROJECT_PRODUCTION_URL;
const dashboardUrl = (env.STAGEPIN_DASHBOARD_URL || (mainDomain && `https://${mainDomain}`))?.replace(/\/$/, '');
if (!apiUrl || !dashboardUrl) {
  console.error('Set STAGEPIN_API_URL and STAGEPIN_DASHBOARD_URL');
  process.exit(1);
}
const region = env.STAGEPIN_API_REGION || 'eu-west-1';
const moved = env.STAGEPIN_MOVED === '1';

const settings = {
  ...env,
  STAGEPIN_API_URL: apiUrl,
  STAGEPIN_API_REGION: region,
  STAGEPIN_DASHBOARD_URL: dashboardUrl,
  STAGEPIN_SHADOW_MODE: 'closed',
  STAGEPIN_SCREENSHOT_SPIKE: '0',
  DASHBOARD_BASE: `${new URL(dashboardUrl).pathname.replace(/\/$/, '')}/`,
  VITE_API_URL: apiUrl,
  VITE_API_REGION: region,
  VITE_WIDGET_URL: `${dashboardUrl}/review.js`,
};
const run = (dir, cmd, ...args) => execFileSync(cmd, args, { cwd: join(root, dir), env: settings, stdio: 'inherit' });

/** Every file under `dir`, as { 'path/inside': bytes }. */
function filesIn(dir) {
  const files = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path).split(sep).join('/')] = new Uint8Array(readFileSync(path));
  }
  return files;
}

rmSync(site, { recursive: true, force: true });
mkdirSync(site);

run('apps/widget', 'node', 'build.mjs');
run('apps/extension', 'node', 'build.mjs');
run('apps/dashboard', 'pnpm', 'build');

cpSync(join(root, 'apps/dashboard/dist'), site, { recursive: true });
for (const name of ['review.js', 'review-capture.js', 'review-heic.js', 'review-share.js', 'review-record.js']) {
  cpSync(join(root, 'apps/widget/dist', name), join(site, name));
}
const extension = zipSync(filesIn(join(root, 'apps/extension/dist')), { level: 9 });
writeFileSync(join(site, 'bitmorepop-extension.zip'), extension);
// Dashboards still open from before the rename ask for the old name.
writeFileSync(join(site, 'stagepin-extension.zip'), extension);

if (moved) {
  // GitHub Pages cannot answer with a redirect, so the page itself moves on. Links in mails,
  // review links and invites keep their path, query and hash.
  const oldBase = env.STAGEPIN_OLD_BASE ?? '/';
  writeFileSync(
    join(site, 'index.html'),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>bitmorepop</title>
    <script>
      // Everything after the old base path is the same on the new address.
      var base = ${JSON.stringify(oldBase.replace(/\/$/, ''))};
      var path = location.pathname;
      if (path.indexOf(base) === 0) path = path.slice(base.length);
      // Exactly one leading slash: the path must stay on the new address.
      path = '/' + path.replace(/^\\/+/, '').replace(/(^|\\/)index\\.html$|\\.html$/, '$1');
      location.replace(${JSON.stringify(dashboardUrl)} + path + location.search + location.hash);
    </script>
  </head>
  <body>
    <p>bitmorepop has moved to <a href="${dashboardUrl}">${dashboardUrl}</a>.</p>
  </body>
</html>
`,
  );
}

if (env.STAGEPIN_STATIC_PAGES === '1') {
  // GitHub Pages has no SPA routing: serve the app for unknown paths too. Those come with a
  // 404 status, so the fixed pages get files of their own.
  const pages = ['sign-in', 'sign-up', 'privacy', 'terms', 'projects', 'archive', 'billing', 'plan', 'approve-plan', 'settings', 'widget-auth', 'auth/callback', 'auth/confirm', 'slack/callback'];
  for (const page of ['404', ...pages]) {
    mkdirSync(dirname(join(site, page)), { recursive: true });
    cpSync(join(site, 'index.html'), join(site, `${page}.html`));
  }
  writeFileSync(join(site, '.nojekyll'), '');
}
console.log(`site/ is built for ${dashboardUrl}${moved ? ' (copy for the old address)' : ''}`);
