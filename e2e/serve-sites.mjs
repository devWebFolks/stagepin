// Runs the worker of apps/sites on Node: uploaded sites at http://<name>-preview.localhost:5175.
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { memoryCache } from '../apps/sites/test/cache.ts';
import worker from '../apps/sites/src/worker.ts';

const port = Number(process.env.SITES_PORT ?? 5175);
const env = { API_URL: process.env.STAGEPIN_API_URL ?? 'http://localhost:8787' };
globalThis.caches = { default: memoryCache() };

createServer(async (req, res) => {
  const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers });
  const response = await worker.fetch(request, env, { waitUntil: (promise) => void promise.catch(console.error) });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res);
  else res.end();
}).listen(port, () => console.log(`uploaded sites on http://*-preview.localhost:${port}`));
