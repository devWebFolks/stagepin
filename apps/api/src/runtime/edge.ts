// Supabase Edge Function entry (Deno). build-edge.mjs bundles this file into
// supabase/functions/api/index.js; `postgres` is loaded by Deno as npm:postgres.
import postgres from 'postgres';
import { app } from '../app';
import { createDb, type SqlExecutor } from '../db';
import type { Env } from '../env';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};

const FUNCTION_PREFIX = '/api';

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

// One small pool per isolate. The pooled connection string does not support prepared
// statements, so they are off.
const sql = postgres(required('SUPABASE_DB_URL'), {
  prepare: false,
  max: 3,
  // Longer than the gap between two background refreshes of an open page: a new connection
  // costs several round trips, so it should outlive the wait for the next request.
  idle_timeout: 90,
  types: {
    // COUNT(*) and other int8 values as numbers.
    int8: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
  },
});

type Sql = postgres.Sql | postgres.TransactionSql;

function executor(db: Sql, inTransaction = false): SqlExecutor {
  return {
    async query(text, params) {
      const rows = await db.unsafe(text, params as postgres.ParameterOrJSON<never>[]);
      return { rows: rows as unknown as Record<string, unknown>[], rowCount: rows.count };
    },
    async transaction(fn) {
      if (inTransaction) return fn(this);
      return (await (db as postgres.Sql).begin((tx) => fn(executor(tx, true)))) as Awaited<ReturnType<typeof fn>>;
    },
  };
}

const env: Env = {
  DB: createDb(executor(sql)),
  SUPABASE_URL: required('SUPABASE_URL'),
  SUPABASE_SECRET_KEY: Deno.env.get('STAGEPIN_STORAGE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  SUPABASE_BUCKET: Deno.env.get('STAGEPIN_BUCKET') ?? 'screenshots',
  ENVIRONMENT: 'production',
  API_URL: required('STAGEPIN_API_URL'),
  DASHBOARD_URL: required('STAGEPIN_DASHBOARD_URL'),
  SITES_URL: Deno.env.get('STAGEPIN_SITES_URL'),
  PLAN_EMAIL: Deno.env.get('STAGEPIN_PLAN_EMAIL'),
  JWT_SECRET: required('STAGEPIN_JWT_SECRET'),
  RESEND_API_KEY: Deno.env.get('RESEND_API_KEY'),
  EMAIL_FROM: Deno.env.get('STAGEPIN_EMAIL_FROM') ?? 'bitmorepop <onboarding@resend.dev>',
  NOTICES_PER_DAY: Number(Deno.env.get('STAGEPIN_NOTICES_PER_DAY')) || undefined,
  CRON_SECRET: Deno.env.get('STAGEPIN_CRON_SECRET'),
  TEST_LOGIN_EMAIL: Deno.env.get('STAGEPIN_TEST_LOGIN_EMAIL'),
  TEST_LOGIN_PASSWORD: Deno.env.get('STAGEPIN_TEST_LOGIN_PASSWORD'),
  GOOGLE_CLIENT_ID: Deno.env.get('STAGEPIN_GOOGLE_CLIENT_ID'),
  GOOGLE_CLIENT_SECRET: Deno.env.get('STAGEPIN_GOOGLE_CLIENT_SECRET'),
  GROQ_API_KEY: Deno.env.get('STAGEPIN_GROQ_API_KEY'),
  SLACK_CLIENT_ID: Deno.env.get('STAGEPIN_SLACK_CLIENT_ID'),
  SLACK_CLIENT_SECRET: Deno.env.get('STAGEPIN_SLACK_CLIENT_SECRET'),
  VIMEO_CLIENT_ID: Deno.env.get('STAGEPIN_VIMEO_CLIENT_ID'),
  VIMEO_CLIENT_SECRET: Deno.env.get('STAGEPIN_VIMEO_CLIENT_SECRET'),
  // Supabase's EdgeRuntime keeps the isolate alive until background promises settle.
  waitUntil: (promise) => (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(promise),
};

Deno.serve((req) => {
  // Requests arrive as /api/v1/...; the app is mounted at /v1.
  const url = new URL(req.url);
  if (url.pathname.startsWith(FUNCTION_PREFIX)) url.pathname = url.pathname.slice(FUNCTION_PREFIX.length) || '/';
  return app.fetch(new Request(url, req), env);
});
