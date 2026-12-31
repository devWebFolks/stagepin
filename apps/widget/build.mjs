import * as esbuild from 'esbuild';
import { minify } from 'terser';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const watch = process.argv.includes('--watch');
const apiUrl = process.env.STAGEPIN_API_URL ?? 'http://localhost:8787';
// Where the database is; empty lets Supabase pick the region.
const apiRegion = process.env.STAGEPIN_API_REGION ?? '';
const dashboardUrl = process.env.STAGEPIN_DASHBOARD_URL ?? 'http://localhost:5173';
const shadowMode = process.env.STAGEPIN_SHADOW_MODE === 'open' ? 'open' : 'closed';
// M3 spike: one-click tab capture. Off by default; dead code is dropped when off.
const screenshotSpike = process.env.STAGEPIN_SCREENSHOT_SPIKE === '1';
const BUDGET_BYTES = 45 * 1024;
// review-capture.js is loaded on demand, only when the automatic screenshot is on.
const CAPTURE_BUDGET_BYTES = 30 * 1024;
const RECORD_BUDGET_BYTES = 17 * 1024;
const SHARE_BUDGET_BYTES = 12 * 1024;

/** esbuild leaves the text of a template literal alone, so the stylesheet is minified here. */
/** @type {esbuild.Plugin} */
const minifyStyles = {
  name: 'minify-styles',
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]styles\.ts$/ }, ({ path }) => {
      const [head, css, tail] = readFileSync(path, 'utf8').split('`');
      if (tail === undefined) throw new Error('styles.ts must hold one template literal');
      const { code } = esbuild.transformSync(css, { loader: 'css', minify: true, target: options.target });
      return { loader: 'ts', contents: `${head}${JSON.stringify(code)}${tail}` };
    });
  },
};

/** @type {esbuild.BuildOptions} */
const options = {
  entryPoints: ['src/main.tsx'],
  outfile: process.env.STAGEPIN_OUTFILE ?? 'dist/review.js',
  bundle: true,
  format: 'iife',
  target: ['es2020', 'safari15'],
  minify: !watch,
  plugins: watch ? [] : [minifyStyles],
  sourcemap: watch ? 'inline' : false,
  jsx: 'automatic',
  jsxImportSource: 'preact',
  legalComments: 'none',
  define: {
    __API_URL__: JSON.stringify(apiUrl),
    __API_REGION__: JSON.stringify(apiRegion),
    __DASHBOARD_URL__: JSON.stringify(dashboardUrl),
    __SHADOW_MODE__: JSON.stringify(shadowMode),
    __SCREENSHOT_SPIKE__: JSON.stringify(screenshotSpike),
    // apps/extension builds its own copy with this on.
    __EXTENSION__: 'false',
  },
  logLevel: 'info',
};

/** @type {esbuild.BuildOptions} */
const captureOptions = {
  ...options,
  entryPoints: ['src/capture-page.ts'],
  outfile: join(dirname(options.outfile), 'review-capture.js'),
};

// HEIC decoder (libheif, about 3 MB). Loaded only for iPhone photos outside Safari.
/** @type {esbuild.BuildOptions} */
const heicOptions = {
  ...options,
  entryPoints: ['src/heic-page.ts'],
  outfile: join(dirname(options.outfile), 'review-heic.js'),
  logLevel: 'warning',
};

// What the Share dialog holds. Loaded only when someone opens it.
/** @type {esbuild.BuildOptions} */
const shareOptions = {
  ...options,
  entryPoints: ['src/share-page.tsx'],
  outfile: join(dirname(options.outfile), 'review-share.js'),
};

// Records the screen and plays recordings. Loaded in Comment mode where the team has connected an account for videos.
/** @type {esbuild.BuildOptions} */
const recordOptions = {
  ...options,
  entryPoints: ['src/record-page.tsx'],
  outfile: join(dirname(options.outfile), 'review-record.js'),
};

if (watch) {
  const ctx = await esbuild.context(options);
  const captureCtx = await esbuild.context(captureOptions);
  const shareCtx = await esbuild.context(shareOptions);
  const recordCtx = await esbuild.context(recordOptions);
  await esbuild.build(heicOptions);
  await Promise.all([recordCtx.watch(), ctx.watch(), captureCtx.watch(), shareCtx.watch()]);
} else {
  await Promise.all([esbuild.build(options), esbuild.build(captureOptions), esbuild.build(heicOptions), esbuild.build(shareOptions), esbuild.build(recordOptions)]);
  // A second pass over the bundle every page loads, and the recorder: about 3% smaller than esbuild leaves them.
  await Promise.all(
    [options.outfile, recordOptions.outfile].map(async (file) => {
      const { code } = await minify(readFileSync(file, 'utf8'), { ecma: 2020, compress: { passes: 2 } });
      writeFileSync(file, code ?? '');
    }),
  );
  const heicGz = gzipSync(readFileSync(heicOptions.outfile)).length;
  console.log(`review-heic.js gzip: ${(heicGz / 1024).toFixed(0)} KB (on demand, no budget)`);
  const captureGz = gzipSync(readFileSync(captureOptions.outfile)).length;
  console.log(`review-capture.js gzip: ${(captureGz / 1024).toFixed(1)} KB (budget 30 KB)`);
  if (captureGz > CAPTURE_BUDGET_BYTES) {
    console.error('review-capture.js exceeds the 30 KB gzip budget');
    process.exit(1);
  }
  const shareGz = gzipSync(readFileSync(shareOptions.outfile)).length;
  console.log(`review-share.js gzip: ${(shareGz / 1024).toFixed(1)} KB (budget 12 KB)`);
  if (shareGz > SHARE_BUDGET_BYTES) {
    console.error('review-share.js exceeds the 12 KB gzip budget');
    process.exit(1);
  }
  const recordGz = gzipSync(readFileSync(recordOptions.outfile)).length;
  console.log(`review-record.js gzip: ${(recordGz / 1024).toFixed(1)} KB (budget 17 KB)`);
  if (recordGz > RECORD_BUDGET_BYTES) {
    console.error('review-record.js exceeds the 17 KB gzip budget');
    process.exit(1);
  }
  const gz = gzipSync(readFileSync(options.outfile)).length;
  console.log(`review.js gzip: ${(gz / 1024).toFixed(1)} KB (budget 45 KB)`);
  if (gz > BUDGET_BYTES) {
    console.error('Bundle exceeds the 45 KB gzip budget');
    process.exit(1);
  }
}
