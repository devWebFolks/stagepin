import type { Env } from './env';
import { screenshotStore } from './storage';
import { UNATTACHED } from './uploads';

const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_DAYS = 365;
// Keeps each statement's parameter list and each storage delete call small.
const BATCH = 40;
const MAX_PARAMS = 90;

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function deleteUploads(env: Env, keys: string[]): Promise<void> {
  for (const part of chunks(keys, MAX_PARAMS)) {
    await screenshotStore(env).delete(part);
    await env.DB.prepare(`DELETE FROM uploads WHERE object_key IN (${part.map(() => '?').join(',')})`)
      .bind(...part)
      .run();
  }
}

/**
 * Daily job (spec section 8): hard-deletes resolved root comments, their replies,
 * screenshots and images 365 days after resolved_at. Also removes uploads never attached to a
 * comment within a day. Open comments are kept.
 */
export async function runRetention(env: Env, now = Date.now()): Promise<{ threads: number; orphans: number }> {
  const cutoff = new Date(now - RETENTION_DAYS * DAY_MS).toISOString();
  let threads = 0;
  for (;;) {
    const { results: roots } = await env.DB.prepare(
      `SELECT id FROM comments WHERE parent_id IS NULL AND status = 'resolved' AND resolved_at < ? LIMIT ${BATCH}`,
    )
      .bind(cutoff)
      .all<{ id: string }>();
    if (roots.length === 0) break;
    const ids = roots.map((r) => r.id);
    const marks = ids.map(() => '?').join(',');
    const { results: shots } = await env.DB.prepare(
      `SELECT screenshot_path AS object_key FROM comments
        WHERE (id IN (${marks}) OR parent_id IN (${marks})) AND screenshot_path IS NOT NULL
       UNION ALL SELECT object_key FROM comment_images WHERE comment_id IN (${marks})`,
    )
      .bind(...ids, ...ids, ...ids)
      .all<{ object_key: string }>();
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM comments WHERE parent_id IN (${marks})`).bind(...ids),
      env.DB.prepare(`DELETE FROM comments WHERE id IN (${marks})`).bind(...ids),
    ]);
    await deleteUploads(env, shots.map((s) => s.object_key));
    threads += ids.length;
  }

  const orphanCutoff = new Date(now - DAY_MS).toISOString();
  const { results: orphans } = await env.DB.prepare(
    `SELECT object_key FROM uploads
      WHERE created_at < ? AND ${UNATTACHED}
      LIMIT 900`,
  )
    .bind(orphanCutoff)
    .all<{ object_key: string }>();
  await deleteUploads(env, orphans.map((o) => o.object_key));
  return { threads, orphans: orphans.length };
}
