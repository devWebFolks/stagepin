import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { createDb } from '../../src/db';
import type { Env } from '../../src/env';
import { runRetention } from '../../src/retention';
import { migrate, pgliteExecutor } from '../../src/runtime/pglite';
import { memoryStore } from '../../src/storage';

const DAY = 24 * 60 * 60 * 1000;

it('keeps the images and screenshots of comments, and deletes them with the thread after a year', async () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const pg = new PGlite();
  await migrate(pg, resolve(root, 'supabase/migrations'), resolve(root, 'apps/api/seed/dev.sql'));
  const env = { DB: createDb(pgliteExecutor(pg)), STORE: memoryStore() } as unknown as Env;

  const project = (await env.DB.prepare('SELECT id FROM projects LIMIT 1').first<{ id: string }>())!.id;
  const user = (await env.DB.prepare('SELECT id FROM users LIMIT 1').first<{ id: string }>())!.id;
  await env.DB.prepare(
    `INSERT INTO comments (id, project_id, number, page_url, page_path, author_user_id, author_name, body, status, anchor, screenshot_path)
     VALUES ('c1', ?, 9001, 'https://x.test/', '/', ?, 'Dana', 'x', 'open', '{}', 'shot')`,
  )
    .bind(project, user)
    .run();
  for (const key of ['shot', 'image-0', 'image-1', 'unused']) {
    await env.STORE!.put(key, new ArrayBuffer(1), 'image/png');
    await env.DB.prepare("INSERT INTO uploads (id, project_id, object_key, uploader_user_id, content_type, size) VALUES (?, ?, ?, ?, 'image/png', 1)")
      .bind(key, project, key, user)
      .run();
  }
  for (const n of [0, 1]) {
    await env.DB.prepare('INSERT INTO comment_images (comment_id, position, object_key) VALUES (?, ?, ?)').bind('c1', n, `image-${n}`).run();
  }
  const kept = async () => {
    const found = await Promise.all(['shot', 'image-0', 'image-1', 'unused'].map(async (key) => ((await env.STORE!.get(key)) ? key : null)));
    return found.filter(Boolean);
  };

  // Two days later only the upload nobody attached goes.
  expect(await runRetention(env, Date.now() + 2 * DAY)).toEqual({ threads: 0, orphans: 1 });
  expect(await kept()).toEqual(['shot', 'image-0', 'image-1']);

  await env.DB.prepare("UPDATE comments SET status = 'resolved', resolved_at = ? WHERE id = 'c1'").bind(new Date().toISOString()).run();
  expect((await runRetention(env, Date.now() + 366 * DAY)).threads).toBe(1);
  expect(await kept()).toEqual([]);
  expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM uploads WHERE project_id = ?').bind(project).first<{ n: number }>())!.n).toBe(0);
});

it('the three-status migration drops deleted comments with their replies and keeps archived ones', async () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const dir = resolve(root, 'supabase/migrations');
  const pg = new PGlite();
  await migrate(pg, dir, resolve(root, 'apps/api/seed/dev.sql'));
  await pg.exec(`
    ALTER TABLE comments ADD COLUMN deleted_at TEXT, ADD COLUMN archived_at TEXT;
    INSERT INTO comments (id, project_id, number, page_url, page_path, author_user_id, author_name, body, status, anchor, deleted_at, archived_at)
      SELECT v.id, p.id, v.number, 'https://x.test/', '/', u.id, 'Dana', 'x', v.status, '{}', v.deleted_at, v.archived_at
        FROM (SELECT id FROM projects LIMIT 1) p, (SELECT id FROM users LIMIT 1) u,
             (VALUES ('gone', 9001, 'open', 'x', NULL), ('kept', 9002, 'resolved', NULL, 'x')) AS v(id, number, status, deleted_at, archived_at);
    INSERT INTO comments (id, project_id, parent_id, page_url, page_path, author_user_id, author_name, body)
      SELECT 'reply', project_id, id, page_url, page_path, author_user_id, author_name, 'y' FROM comments WHERE id = 'gone';
  `);
  await pg.exec(readFileSync(resolve(dir, '20261216000018_three_statuses.sql'), 'utf8'));
  expect((await pg.query("SELECT id, status FROM comments WHERE id IN ('gone', 'kept', 'reply')")).rows).toEqual([{ id: 'kept', status: 'resolved' }]);
});
