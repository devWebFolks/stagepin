import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { AUTO_ARCHIVE_DAYS } from '@stagepin/shared/schemas';
import { archiveUnused } from '../../src/auto-archive';
import { app } from '../../src/app';
import { sha256Hex } from '../../src/crypto';
import { createDb } from '../../src/db';
import type { Env } from '../../src/env';
import { migrate, pgliteExecutor } from '../../src/runtime/pglite';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const ago = (days: number) => new Date(now - days * DAY).toISOString();

it('archives only the sites nobody has used for a month', async () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const pg = new PGlite();
  await migrate(pg, resolve(root, 'supabase/migrations'), resolve(root, 'apps/api/seed/dev.sql'));
  const env = { DB: createDb(pgliteExecutor(pg)), DASHBOARD_URL: 'http://dash.test', JWT_SECRET: 'x'.repeat(32) } as unknown as Env;
  const workspace = (await env.DB.prepare('SELECT id FROM workspaces LIMIT 1').first<{ id: string }>())!.id;
  const user = (await env.DB.prepare('SELECT id FROM users LIMIT 1').first<{ id: string }>())!.id;

  const old = ago(AUTO_ARCHIVE_DAYS + 1);
  const recent = ago(AUTO_ARCHIVE_DAYS - 1);
  const site = (id: string, created: string, seen: string | null, restored: string | null = null, archived: string | null = null) =>
    env.DB.prepare(
      `INSERT INTO projects (id, workspace_id, name, public_key, allowed_hosts, created_at, widget_seen_at, restored_at, archived_at)
       VALUES (?, ?, ?, ?, '[]', ?, ?, ?, ?)`,
    )
      .bind(id, workspace, id, `key-${id}`, created, seen, restored, archived)
      .run();
  await site('unused', ago(90), old);
  await site('never-installed', old, null);
  await site('new', recent, null);
  await site('visited', ago(90), recent);
  await site('commented', ago(90), old);
  await site('restored', ago(90), old, recent);
  await site('by-hand', ago(90), old, null, old);
  await env.DB.prepare(
    `INSERT INTO comments (id, project_id, number, page_url, page_path, author_user_id, author_name, body, status, anchor, created_at)
     VALUES ('c', 'commented', 9001, 'https://x.test/', '/', ?, 'Dana', 'x', 'open', '{}', ?)`,
  )
    .bind(user, recent)
    .run();

  expect(await archiveUnused(env, now)).toBe(2);
  const { results } = await env.DB.prepare("SELECT id, archived_at, auto_archived FROM projects WHERE archived_at IS NOT NULL ORDER BY id").all();
  expect(results).toEqual([
    { id: 'by-hand', archived_at: old, auto_archived: false },
    { id: 'never-installed', archived_at: new Date(now).toISOString(), auto_archived: true },
    { id: 'unused', archived_at: new Date(now).toISOString(), auto_archived: true },
  ]);
  // The next day has nothing left to do.
  expect(await archiveUnused(env, now)).toBe(0);

  // The owner brings one back, and its month starts again.
  await env.DB.prepare('INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
    .bind('s', user, await sha256Hex('token'), ago(-1))
    .run();
  const patch = async (body: object) => {
    const res = await app.request(
      '/v1/projects/unused',
      { method: 'PATCH', headers: { Origin: 'http://dash.test', Authorization: 'Bearer token', 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
      env,
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { project: object }).project;
  };
  expect(await patch({ name: 'Renamed' })).toMatchObject({ name: 'Renamed', autoArchived: true });
  expect(await patch({ archived: false })).toMatchObject({ archivedAt: null, autoArchived: false });
  expect(await archiveUnused(env, now)).toBe(0);
  expect(await patch({ archived: true })).toMatchObject({ archivedAt: expect.any(String), autoArchived: false });
});
