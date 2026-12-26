// Builds the one function that answers on every host of the project, in the form Vercel deploys as it is:
// https://vercel.com/docs/build-output-api. No files of the repository are served next to it.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const apiUrl = process.env.STAGEPIN_API_URL?.replace(/\/$/, '');
if (!apiUrl) {
  console.error('Set STAGEPIN_API_URL');
  process.exit(1);
}

const out = fileURLToPath(new URL('.vercel/output/', import.meta.url));
const fn = `${out}functions/site.func/`;
rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });

await build({
  entryPoints: [fileURLToPath(new URL('src/vercel.ts', import.meta.url))],
  outfile: `${fn}index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // Some packages still ask for Node's own modules with require().
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  define: {
    'process.env.STAGEPIN_API_URL': JSON.stringify(apiUrl),
    'process.env.STAGEPIN_API_REGION': JSON.stringify(process.env.STAGEPIN_API_REGION || 'eu-west-1'),
  },
});

const json = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
json(`${fn}.vc-config.json`, {
  runtime: 'nodejs22.x',
  handler: 'index.mjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  supportsResponseStreaming: true,
  maxDuration: 60,
  // Dublin, next to the database and the storage.
  regions: ['dub1'],
});
json(`${out}config.json`, {
  version: 3,
  routes: [
    // The function refuses service workers too, but a script that the CDN holds would not get that far.
    { src: '/.*', has: [{ type: 'header', key: 'service-worker' }], status: 403 },
    { src: '/.*', dest: '/site' },
  ],
});
console.log('The function for uploaded sites is built');
