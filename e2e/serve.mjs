// Minimal static server for fixtures/ plus the built widget at /review.js and the bundles it loads on demand.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixtures = join(root, 'fixtures');
const widgetDist = join(root, 'apps/widget/dist');
const port = Number(process.env.FIXTURES_PORT ?? 5174);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let file;
    if (/^\/review(-capture|-heic|-share)?\.js$/.test(url.pathname)) {
      file = join(widgetDist, url.pathname.slice(1));
    } else {
      file = normalize(join(fixtures, decodeURIComponent(url.pathname)));
      if (!file.startsWith(fixtures)) throw new Error('outside fixtures');
      // The SPA fixture serves its shell for every route it owns.
      if (url.pathname.startsWith('/spa/') && !(await stat(file).catch(() => null))) file = join(fixtures, 'spa');
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`fixtures on http://localhost:${port}`));
