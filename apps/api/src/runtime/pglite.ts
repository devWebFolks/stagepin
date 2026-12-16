import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import type { QueryResult, SqlExecutor } from '../db';

// COUNT(*) and other int8 values come back as numbers, as they did on D1.
const PARSERS = { 20: (value: string) => Number(value) };
// postgres.js in production encodes every json parameter, a ready JSON string too. The same
// here, so that a query which breaks there breaks in the tests: pass such a string as `?::text::jsonb`.
const SERIALIZERS = { 114: (value: unknown) => JSON.stringify(value), 3802: (value: unknown) => JSON.stringify(value) };

type Queryable = Pick<PGlite, 'query'> | Transaction;

function wrap(db: Queryable, root?: PGlite): SqlExecutor {
  return {
    async query(text, params): Promise<QueryResult> {
      const res = await db.query<Record<string, unknown>>(text, params, { parsers: PARSERS, serializers: SERIALIZERS });
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async transaction(fn) {
      if (!root) return fn(this); // already inside one
      return root.transaction((tx) => fn(wrap(tx)));
    },
  };
}

/** Executor for local development and tests, backed by in-process Postgres (PGlite). */
export function pgliteExecutor(db: PGlite): SqlExecutor {
  return wrap(db, db);
}

/** Applies supabase/migrations in file-name order, then an optional seed file. */
export async function migrate(db: PGlite, migrationsDir: string, seedFile?: string): Promise<void> {
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
  }
  if (seedFile) await db.exec(readFileSync(seedFile, 'utf8'));
}
