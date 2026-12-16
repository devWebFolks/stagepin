import type { Env } from './env';
import { screenshotStore } from './storage';

// Keeps each statement's parameter list and each storage delete call small.
export const BATCH = 40;
const MAX_PARAMS = 90;

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function deleteUploads(env: Env, keys: string[]): Promise<void> {
  for (const part of chunks(keys, MAX_PARAMS)) {
    await screenshotStore(env).delete(part);
    await env.DB.prepare(`DELETE FROM uploads WHERE object_key IN (${part.map(() => '?').join(',')})`)
      .bind(...part)
      .run();
  }
}

/** Deletes comments for good, with their replies, screenshots and images. */
export async function deleteComments(env: Env, all: string[]): Promise<void> {
  for (const ids of chunks(all, BATCH)) {
    const marks = ids.map(() => '?').join(',');
    const { results: files } = await env.DB.prepare(
      `SELECT screenshot_path AS object_key FROM comments
        WHERE (id IN (${marks}) OR parent_id IN (${marks})) AND screenshot_path IS NOT NULL
       UNION ALL
       SELECT i.object_key FROM comment_images i JOIN comments c ON c.id = i.comment_id
        WHERE c.id IN (${marks}) OR c.parent_id IN (${marks})`,
    )
      .bind(...ids, ...ids, ...ids, ...ids)
      .all<{ object_key: string }>();
    // Replies, images and mentions go with their comment (ON DELETE CASCADE).
    await env.DB.prepare(`DELETE FROM comments WHERE id IN (${marks})`)
      .bind(...ids)
      .run();
    try {
      await deleteUploads(env, files.map((f) => f.object_key));
    } catch (error) {
      // The comment is gone either way. Files nobody uses are removed by the daily job.
      console.error('[delete] files left for the daily job', error);
    }
  }
}
