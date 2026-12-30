// Builds the unpacked extension into dist/. Everything it runs is inside the package:
// the Chrome Web Store does not allow code loaded from a server.
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const apiUrl = process.env.STAGEPIN_API_URL ?? 'http://localhost:8787';
// Where the database is; empty lets Supabase pick the region.
const apiRegion = process.env.STAGEPIN_API_REGION ?? '';
const dashboardUrl = (process.env.STAGEPIN_DASHBOARD_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const shadowMode = process.env.STAGEPIN_SHADOW_MODE === 'open' ? 'open' : 'closed';
const grant = (process.env.STAGEPIN_EXT_GRANT ?? '').split(',').filter(Boolean);
const outdir = process.env.STAGEPIN_EXT_OUTDIR ?? here('dist');
const { version } = JSON.parse(readFileSync(here('package.json'), 'utf8'));

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });
cpSync(here('static'), outdir, { recursive: true });

await esbuild.build({
  entryPoints: {
    background: here('src/background.ts'),
    content: here('src/content.ts'),
    dashboard: here('src/dashboard.ts'),
    popup: here('src/popup.tsx'),
    // The widget itself, under the names it uses to load its own parts.
    review: here('../widget/src/main.tsx'),
    'review-capture': here('../widget/src/capture-page.ts'),
    'review-heic': here('../widget/src/heic-page.ts'),
    'review-share': here('../widget/src/share-page.tsx'),
    'review-record': here('../widget/src/record-page.tsx'),
  },
  outdir,
  bundle: true,
  format: 'iife',
  target: ['chrome120'],
  minify: true,
  jsx: 'automatic',
  jsxImportSource: 'preact',
  legalComments: 'none',
  define: {
    __API_URL__: JSON.stringify(apiUrl),
    __API_REGION__: JSON.stringify(apiRegion),
    __DASHBOARD_URL__: JSON.stringify(dashboardUrl),
    __SHADOW_MODE__: JSON.stringify(shadowMode),
    __SCREENSHOT_SPIKE__: 'false',
    __EXTENSION__: 'true',
  },
  logLevel: 'warning',
});

// Chrome refuses to run a file that holds noncharacters such as U+FFFE ("It isn't UTF-8
// encoded"), and esbuild leaves them raw inside regular expressions. An escape means the same.
for (const name of readdirSync(outdir).filter((f) => f.endsWith('.js'))) {
  const code = readFileSync(`${outdir}/${name}`, 'utf8');
  const escaped = code.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  if (escaped !== code) writeFileSync(`${outdir}/${name}`, escaped);
}

const dashboard = new URL(dashboardUrl);
// Match patterns have no port; a host pattern covers every port.
const dashboardPattern = `${dashboard.protocol}//${dashboard.hostname}${dashboard.pathname.replace(/\/$/, '')}/*`;

const icons = Object.fromEntries([16, 32, 48, 128].map((size) => [size, `icons/${size}.png`]));
const manifest = {
  manifest_version: 3,
  name: 'bitmorepop',
  description: 'Pin comments to any site, without adding a script to it.',
  version,
  minimum_chrome_version: '120',
  icons,
  action: { default_popup: 'popup.html', default_icon: icons, default_title: 'bitmorepop' },
  background: { service_worker: 'background.js' },
  // activeTab: the address of the tab the icon was clicked on. Other tabs stay unknown.
  permissions: ['activeTab', 'scripting', 'storage'],
  host_permissions: [dashboardPattern, ...grant],
  // Asked for one site at a time, when someone turns comments on there. One pattern for both
  // schemes: Chrome refuses a request for *://host/* when http and https are listed apart.
  optional_host_permissions: ['*://*/*'],
  content_scripts: [{ matches: [dashboardPattern], js: ['dashboard.js'], run_at: 'document_idle' }],
};
writeFileSync(`${outdir}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`bitmorepop extension ${version} in ${outdir}`);
