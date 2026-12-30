import type { Env } from './env';
import { dropVideos } from './recordings';
import { dropUploads } from './site-uploads';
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

/**
 * Deletes a site archived by `cutoff` for good, with everything that belongs to it. The files go
 * first: their list goes with the site, so a site whose files could not be deleted stays, to be
 * tried again. False when the site was restored in the meantime.
 */
export async function deleteArchivedProject(env: Env, id: string, cutoff: string): Promise<boolean> {
  const still = await env.DB.prepare('SELECT 1 AS yes FROM projects WHERE id = ? AND archived_at <= ?').bind(id, cutoff).first();
  if (!still) return false;
  const { results: files } = await env.DB.prepare('SELECT object_key FROM uploads WHERE project_id = ?')
    .bind(id)
    .all<{ object_key: string }>();
  await deleteUploads(env, files.map((f) => f.object_key));
  await dropUploads(env, 'project_id = ?', [id]);
  const { results: videos } = await env.DB.prepare('SELECT id FROM recordings WHERE project_id = ?').bind(id).all<{ id: string }>();
  await dropVideos(env, videos.map((v) => v.id));
  // Comments, links, guests, members and the rest go with their site (ON DELETE CASCADE).
  const { results } = await env.DB.prepare('DELETE FROM projects WHERE id = ? AND archived_at <= ? RETURNING id')
    .bind(id, cutoff)
    .all<{ id: string }>();
  return results.length > 0;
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
    const { results: videos } = await env.DB.prepare(`SELECT id FROM recordings WHERE comment_id IN (${marks})`).bind(...ids).all<{ id: string }>();
    // Replies, images and mentions go with their comment (ON DELETE CASCADE).
    await env.DB.prepare(`DELETE FROM comments WHERE id IN (${marks})`)
      .bind(...ids)
      .run();
    try {
      await deleteUploads(env, files.map((f) => f.object_key));
      await dropVideos(env, videos.map((v) => v.id));
    } catch (error) {
      // The comment is gone either way. Files nobody uses are removed by the daily job.
      console.error('[delete] files left for the daily job', error);
    }
  }
}
