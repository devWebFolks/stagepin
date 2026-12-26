// Local development and test server: the same Hono app on Node, with in-process Postgres
// (PGlite) migrated from supabase/migrations and in-memory screenshot storage.
// Magic links are printed as `[mail] to=… link=…` because RESEND_API_KEY is empty.
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { PGlite } from '@electric-sql/pglite';
import { app } from '../app';
import { createDb } from '../db';
import type { Env } from '../env';
import { memoryStore } from '../storage';
import { migrate, pgliteExecutor } from './pglite';

const root = resolve(process.env.STAGEPIN_ROOT ?? process.cwd());
const port = Number(process.env.API_PORT ?? 8787);
const mailLog = process.env.MAIL_LOG;

const pg = new PGlite(process.env.PGLITE_DIR || undefined);
await migrate(pg, resolve(root, 'supabase/migrations'), resolve(root, 'apps/api/seed/dev.sql'));

if (mailLog) {
  // Mirror magic-link log lines into a file the tests read.
  const log = console.log.bind(console);
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(' ');
    if (line.includes('[mail]')) appendFileSync(mailLog, `${line}\n`);
    log(...args);
  };
}

const store = memoryStore(`http://localhost:${port}`);

const env: Env = {
  DB: createDb(pgliteExecutor(pg)),
  STORE: store,
  ENVIRONMENT: 'development',
  API_URL: process.env.API_URL ?? `http://localhost:${port}`,
  DASHBOARD_URL: process.env.DASHBOARD_URL ?? 'http://localhost:5173',
  SITES_URL: process.env.SITES_URL,
  SITES_USERS: process.env.SITES_USERS,
  JWT_SECRET: process.env.JWT_SECRET ?? 'dev-secret-dev-secret-dev-secret-0123456789',
  RESEND_API_KEY: process.env.RESEND_API_KEY ?? '',
  EMAIL_FROM: 'Stagepin <login@example.com>',
  CRON_SECRET: process.env.CRON_SECRET ?? 'dev-cron-secret',
  NOTICES_PER_DAY: Number(process.env.NOTICES_PER_DAY) || undefined,
  TEST_LOGIN_EMAIL: process.env.TEST_LOGIN_EMAIL,
  TEST_LOGIN_PASSWORD: process.env.TEST_LOGIN_PASSWORD,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  GOOGLE_AUTH_URL: process.env.GOOGLE_AUTH_URL,
  GOOGLE_TOKEN_URL: process.env.GOOGLE_TOKEN_URL,
  SLACK_CLIENT_ID: process.env.SLACK_CLIENT_ID,
  SLACK_CLIENT_SECRET: process.env.SLACK_CLIENT_SECRET,
  SLACK_AUTH_URL: process.env.SLACK_AUTH_URL,
  SLACK_TOKEN_URL: process.env.SLACK_TOKEN_URL,
  SLACK_HOOKS_ORIGIN: process.env.SLACK_HOOKS_ORIGIN,
};

/** Stands in for Supabase Storage: the files behind the links of the in-memory store, also to parts of them. */
async function storage(key: string, req: Request): Promise<Response> {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, PUT' };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const known = await store.get(key);
  if (req.method === 'PUT') {
    if (known) return new Response(null, { status: 409, headers });
    await store.put(key, await req.arrayBuffer(), req.headers.get('Content-Type') ?? '');
    return Response.json({ Key: key }, { headers });
  }
  if (!known) return new Response(null, { status: 400, headers });
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.get('Range') ?? '');
  const body = known.body as ArrayBuffer;
  const part = range ? body.slice(Number(range[1]), Number(range[2]) + 1) : body;
  return new Response(part, { status: range ? 206 : 200, headers: { ...headers, 'Content-Type': known.contentType } });
}

const STORAGE = '/storage/';
const handle = (req: Request) => {
  const { pathname } = new URL(req.url);
  return pathname.startsWith(STORAGE) ? storage(pathname.slice(STORAGE.length), req) : app.fetch(req, env);
};

serve({ fetch: handle, port }, () => {
  console.log(`api on http://localhost:${port}`);
});
