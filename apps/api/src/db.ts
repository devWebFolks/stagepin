// A small D1-style query interface over Postgres, so the API code stays the same on
// Supabase (postgres.js in an Edge Function) and in tests (PGlite in Node).

export type Row = Record<string, unknown>;
export type QueryResult = { rows: Row[]; rowCount: number };

/** Runs one statement with $1…$n parameters. */
export interface SqlExecutor {
  query(text: string, params: unknown[]): Promise<QueryResult>;
  /** Runs fn inside one transaction; rolls back if it throws. */
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}

export type RunResult = { meta: { changes: number } };

export interface Statement {
  readonly text: string;
  readonly params: unknown[];
  bind(...values: unknown[]): Statement;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[] }>;
  run(): Promise<RunResult>;
}

export interface Db {
  prepare(sql: string): Statement;
  /** Runs statements in one transaction and returns each statement's rows. */
  batch<T = Row>(statements: Statement[]): Promise<{ results: T[] }[]>;
}

/**
 * Turns SQLite-style placeholders into Postgres ones: `?N` becomes `$N`, and a bare `?`
 * takes the number after the highest one used so far (SQLite's rule). Quoted text is left alone.
 */
export function toPgPlaceholders(sql: string): string {
  let out = '';
  let highest = 0;
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]!;
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch !== '?') {
      out += ch;
      continue;
    }
    let digits = '';
    while (i + 1 < sql.length && /[0-9]/.test(sql[i + 1]!)) digits += sql[++i];
    const n = digits ? Number(digits) : highest + 1;
    highest = Math.max(highest, n);
    out += `$${n}`;
  }
  return out;
}

class PgStatement implements Statement {
  constructor(
    private readonly exec: SqlExecutor,
    readonly text: string,
    readonly params: unknown[] = [],
  ) {}

  bind(...values: unknown[]): Statement {
    return new PgStatement(this.exec, this.text, values.map((v) => (v === undefined ? null : v)));
  }

  async first<T>(): Promise<T | null> {
    const { rows } = await this.exec.query(this.text, this.params);
    return (rows[0] as T | undefined) ?? null;
  }

  async all<T>(): Promise<{ results: T[] }> {
    const { rows } = await this.exec.query(this.text, this.params);
    return { results: rows as T[] };
  }

  async run(): Promise<RunResult> {
    const { rowCount } = await this.exec.query(this.text, this.params);
    return { meta: { changes: rowCount } };
  }
}

export function createDb(exec: SqlExecutor): Db {
  return {
    prepare: (sql) => new PgStatement(exec, toPgPlaceholders(sql)),
    batch: <T>(statements: Statement[]) =>
      exec.transaction(async (tx) => {
        const out: { results: T[] }[] = [];
        for (const s of statements) out.push({ results: (await tx.query(s.text, s.params)).rows as T[] });
        return out;
      }),
  };
}
