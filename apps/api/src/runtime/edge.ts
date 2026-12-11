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
  idle_timeout: 20,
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

/** Secrets set before the rename keep their STAGEPIN_ names; either name works. */
const setting = (name: string) => Deno.env.get(`PINDROP_${name}`) ?? Deno.env.get(`STAGEPIN_${name}`);

function requiredSetting(name: string): string {
  const value = setting(name);
  if (!value) throw new Error(`PINDROP_${name} is not set`);
  return value;
}

const env: Env = {
  DB: createDb(executor(sql)),
  SUPABASE_URL: required('SUPABASE_URL'),
  SUPABASE_SECRET_KEY: setting('STORAGE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  SUPABASE_BUCKET: setting('BUCKET') ?? 'screenshots',
  ENVIRONMENT: 'production',
  API_URL: requiredSetting('API_URL'),
  DASHBOARD_URL: requiredSetting('DASHBOARD_URL'),
  JWT_SECRET: requiredSetting('JWT_SECRET'),
  RESEND_API_KEY: Deno.env.get('RESEND_API_KEY'),
  EMAIL_FROM: setting('EMAIL_FROM') ?? 'Pindrop <onboarding@resend.dev>',
  CRON_SECRET: setting('CRON_SECRET'),
};

Deno.serve((req) => {
  // Requests arrive as /api/v1/...; the app is mounted at /v1.
  const url = new URL(req.url);
  if (url.pathname.startsWith(FUNCTION_PREFIX)) url.pathname = url.pathname.slice(FUNCTION_PREFIX.length) || '/';
  return app.fetch(new Request(url, req), env);
});
