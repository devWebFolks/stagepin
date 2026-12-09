// Bundles the API into one file for the Supabase Edge Function `api`.
// `postgres` stays external and is loaded by Deno from npm.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const apiDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outfile = resolve(apiDir, '../../supabase/functions/api/index.js');

await build({
  entryPoints: [resolve(apiDir, 'src/runtime/edge.ts')],
  outfile,
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  target: 'es2022',
  mainFields: ['module', 'main'],
  conditions: ['worker', 'browser'],
  minify: true,
  legalComments: 'none',
  plugins: [
    {
      name: 'npm-postgres',
      setup(b) {
        b.onResolve({ filter: /^postgres$/ }, () => ({ path: 'npm:postgres@3.4.10', external: true }));
      },
    },
  ],
  logLevel: 'info',
});
console.log(`edge bundle: ${outfile}`);
