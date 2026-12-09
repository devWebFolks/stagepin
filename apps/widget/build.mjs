import * as esbuild from 'esbuild';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const apiUrl = process.env.STAGEPIN_API_URL ?? 'http://localhost:8787';
const dashboardUrl = process.env.STAGEPIN_DASHBOARD_URL ?? 'http://localhost:5173';
const shadowMode = process.env.STAGEPIN_SHADOW_MODE === 'open' ? 'open' : 'closed';
// M3 spike: one-click tab capture. Off by default; dead code is dropped when off.
const screenshotSpike = process.env.STAGEPIN_SCREENSHOT_SPIKE === '1';
const BUDGET_BYTES = 45 * 1024;

/** @type {esbuild.BuildOptions} */
const options = {
  entryPoints: ['src/main.tsx'],
  outfile: process.env.STAGEPIN_OUTFILE ?? 'dist/review.js',
  bundle: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  jsx: 'automatic',
  jsxImportSource: 'preact',
  legalComments: 'none',
  define: {
    __API_URL__: JSON.stringify(apiUrl),
    __DASHBOARD_URL__: JSON.stringify(dashboardUrl),
    __SHADOW_MODE__: JSON.stringify(shadowMode),
    __SCREENSHOT_SPIKE__: JSON.stringify(screenshotSpike),
  },
  logLevel: 'info',
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
  const gz = gzipSync(readFileSync(options.outfile)).length;
  console.log(`review.js gzip: ${(gz / 1024).toFixed(1)} KB (budget 45 KB)`);
  if (gz > BUDGET_BYTES) {
    console.error('Bundle exceeds the 45 KB gzip budget');
    process.exit(1);
  }
}
