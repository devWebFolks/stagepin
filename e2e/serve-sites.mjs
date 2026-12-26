// Shows uploaded sites the way apps/sites does on Vercel: at http://<name>.preview.localhost:5175.
import { createServer } from 'node:http';
import { onNode } from '../apps/sites/src/node.ts';
import { serve } from '../apps/sites/src/serve.ts';
import { memoryHost } from '../apps/sites/test/memory-host.ts';

const port = Number(process.env.SITES_PORT ?? 5175);
const env = { API_URL: process.env.STAGEPIN_API_URL ?? 'http://localhost:8787' };
const host = memoryHost();

createServer(onNode((request) => serve(request, env, host))).listen(port, () => console.log(`uploaded sites on http://*.preview.localhost:${port}`));
