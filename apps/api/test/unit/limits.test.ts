import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { createDb } from '../../src/db';
import type { Env } from '../../src/env';
import { NOTICES_PER_DAY, PROJECT_NOTICES_PER_DAY, reserveNotice } from '../../src/limits';
import { migrate, pgliteExecutor } from '../../src/runtime/pglite';

it('mentions and invites stop at the daily limits, of one site and of all, and start again a day later', async () => {
  const pg = new PGlite();
  await migrate(pg, resolve(import.meta.dirname, '../../../../supabase/migrations'));
  await pg.exec(`INSERT INTO workspaces (id, name) VALUES ('w', 'W');
    INSERT INTO projects (id, workspace_id, name, public_key, allowed_hosts) SELECT 'p' || n, 'w', 'P', 'key' || n, '[]' FROM generate_series(1, 4) n`);
  const env = { DB: createDb(pgliteExecutor(pg)) } as Env;
  const send = async (project: string, times: number) =>
    (await Promise.all(Array.from({ length: times }, () => reserveNotice(env, project)))).filter(Boolean).length;

  expect(await send('p1', PROJECT_NOTICES_PER_DAY + 10)).toBe(PROJECT_NOTICES_PER_DAY);
  expect(await send('p2', 20)).toBe(20);
  expect(await send('p3', 20)).toBe(NOTICES_PER_DAY - PROJECT_NOTICES_PER_DAY - 20);
  expect(await send('p4', 1)).toBe(0);

  await pg.exec(`UPDATE mail_log SET created_at = '2020-01-01T00:00:00.000Z'`);
  expect(await send('p1', 1)).toBe(1);
}, 60_000);
