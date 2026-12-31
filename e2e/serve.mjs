// Minimal static server for fixtures/ plus the built widget at /review.js and the bundles it loads on demand.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixtures = join(root, 'fixtures');
const widgetDist = join(root, 'apps/widget/dist');
const port = Number(process.env.FIXTURES_PORT ?? 5174);
// /strict/ is /plain/ on a site nobody could add the script to: no snippet, and a policy that
// blocks foreign scripts, requests and images. For the Chrome extension.
const STRICT_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'";
// Any page with ?no-frames is sent by a site that forbids all frames, for the responsive view.
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const strict = url.pathname.startsWith('/strict/');
    if (strict) url.pathname = url.pathname.replace('/strict/', '/plain/');
    let file;
    if (/^\/review(-capture|-heic|-share|-record)?\.js$/.test(url.pathname)) {
      file = join(widgetDist, url.pathname.slice(1));
    } else {
      file = normalize(join(fixtures, decodeURIComponent(url.pathname)));
      if (!file.startsWith(fixtures)) throw new Error('outside fixtures');
      // The SPA fixture serves its shell for every route it owns.
      if (url.pathname.startsWith('/spa/') && !(await stat(file).catch(() => null))) file = join(fixtures, 'spa');
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    }
    let body = await readFile(file);
    if (strict) body = String(body).replace(/<script[^>]*data-project[^>]*><\/script>/g, '').replaceAll('/plain/', '/strict/');
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      ...(url.searchParams.has('no-frames') ? { 'Content-Security-Policy': "frame-ancestors 'none'" } : {}),
      ...(strict ? { 'Content-Security-Policy': STRICT_CSP } : {}),
      // A site that forbids frames, for browsers with this cookie.
      ...(req.headers.cookie?.includes('fixture-no-frames=1') ? { 'X-Frame-Options': 'DENY' } : {}),
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`fixtures on http://localhost:${port}`));
