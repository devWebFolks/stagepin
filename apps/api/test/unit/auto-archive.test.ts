import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { ARCHIVE_KEPT_DAYS, AUTO_ARCHIVE_DAYS } from '@stagepin/shared/schemas';
import { archiveUnused, deleteArchived } from '../../src/auto-archive';
import { app } from '../../src/app';
import { sha256Hex } from '../../src/crypto';
import { createDb } from '../../src/db';
import type { Env } from '../../src/env';
import { migrate, pgliteExecutor } from '../../src/runtime/pglite';
import { memoryStore } from '../../src/storage';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const ago = (days: number) => new Date(now - days * DAY).toISOString();

it('archives only the sites nobody has used for a month', async () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const pg = new PGlite();
  await migrate(pg, resolve(root, 'supabase/migrations'), resolve(root, 'apps/api/seed/dev.sql'));
  const env = { DB: createDb(pgliteExecutor(pg)), DASHBOARD_URL: 'http://dash.test', JWT_SECRET: 'x'.repeat(32) } as unknown as Env;
  const workspace = (await env.DB.prepare('SELECT id FROM workspaces LIMIT 1').first<{ id: string }>())!.id;
  await env.DB.prepare("UPDATE workspaces SET plan = 'unlimited'").run(); // several sites come back below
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

it('deletes a site with all its files after 90 days in the archive', async () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const pg = new PGlite();
  await migrate(pg, resolve(root, 'supabase/migrations'), resolve(root, 'apps/api/seed/dev.sql'));
  const store = memoryStore();
  const env = { DB: createDb(pgliteExecutor(pg)), STORE: store } as unknown as Env;
  const workspace = (await env.DB.prepare('SELECT id FROM workspaces LIMIT 1').first<{ id: string }>())!.id;
  const user = (await env.DB.prepare('SELECT id FROM users LIMIT 1').first<{ id: string }>())!.id;
  const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM projects').first<{ n: number }>())!.n;

  const old = ago(ARCHIVE_KEPT_DAYS + 1);
  const site = async (id: string, archived: string | null, automatic = false) => {
    await env.DB.prepare(
      `INSERT INTO projects (id, workspace_id, name, public_key, allowed_hosts, created_at, archived_at, auto_archived, preview_shot_path)
       VALUES (?, ?, ?, ?, '[]', ?, ?, ?, ?)`,
    )
      .bind(id, workspace, id, `key-${id}`, ago(400), archived, automatic, `${id}/preview`)
      .run();
    await env.DB.prepare(
      `INSERT INTO comments (id, project_id, number, page_url, page_path, author_user_id, author_name, body, status, anchor, screenshot_path)
       VALUES (?, ?, 1, 'https://x.test/', '/', ?, 'Dana', 'x', 'open', '{}', ?)`,
    )
      .bind(`c-${id}`, id, user, `${id}/shot`)
      .run();
    for (const name of ['preview', 'shot', 'file']) {
      await store.put(`${id}/${name}`, new ArrayBuffer(1), 'image/png');
      await env.DB.prepare("INSERT INTO uploads (id, project_id, object_key, uploader_user_id, content_type, size) VALUES (?, ?, ?, ?, 'image/png', 1)")
        .bind(`${id}-${name}`, id, `${id}/${name}`, user)
        .run();
    }
    await env.DB.prepare('INSERT INTO comment_images (comment_id, position, object_key, file_name) VALUES (?, 0, ?, ?)').bind(`c-${id}`, `${id}/file`, 'brief.pdf').run();
  };
  await site('by-hand', old);
  await site('automatic', old, true);
  await site('fresh', ago(ARCHIVE_KEPT_DAYS - 1));
  await site('active', null);
  const files = async (id: string) => (await Promise.all(['preview', 'shot', 'file'].map((name) => store.get(`${id}/${name}`)))).filter(Boolean).length;
  const left = async () => (await env.DB.prepare("SELECT id FROM projects WHERE created_at = ? ORDER BY id").bind(ago(400)).all<{ id: string }>()).results.map((r) => r.id);

  // Storage is down: the sites stay, so that their files are not forgotten.
  const down = { ...env, STORE: { ...store, delete: () => Promise.reject(new Error('down')) } } as Env;
  expect(await deleteArchived(down, now)).toBe(0);
  expect(await left()).toEqual(['active', 'automatic', 'by-hand', 'fresh']);

  expect(await deleteArchived(env, now)).toBe(2);
  expect(await left()).toEqual(['active', 'fresh']);
  expect(await Promise.all(['by-hand', 'automatic', 'fresh', 'active'].map(files))).toEqual([0, 0, 3, 3]);
  for (const table of ['comments', 'uploads']) {
    expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE project_id IN ('by-hand', 'automatic')`).first<{ n: number }>())!.n).toBe(0);
  }
  expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM projects').first<{ n: number }>())!.n).toBe(before + 2);
  expect(await deleteArchived(env, now)).toBe(0);
});
