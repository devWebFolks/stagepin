import { dropIdleAgents } from './agent-access';
import { BATCH, deleteComments, deleteUploads } from './deletion';
import type { Env } from './env';
import { dropUnusedVideos } from './recordings';
import { dropStaleUploads } from './site-uploads';
import { UNATTACHED } from './uploads';

const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_DAYS = 365;

/**
 * Daily job (spec section 8): hard-deletes resolved root comments, their replies,
 * screenshots and images 365 days after resolved_at. Also removes uploads never attached to a
 * comment within a day, the log behind the rate limits and sign-in codes nobody used. Open comments are kept.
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
    await deleteComments(env, roots.map((r) => r.id));
    threads += roots.length;
  }

  const dayAgo = new Date(now - DAY_MS).toISOString();
  const { results: orphans } = await env.DB.prepare(
    `SELECT object_key FROM uploads
      WHERE created_at < ? AND ${UNATTACHED}
      LIMIT 900`,
  )
    .bind(dayAgo)
    .all<{ object_key: string }>();
  await deleteUploads(env, orphans.map((o) => o.object_key));
  await dropStaleUploads(env, dayAgo);
  await dropUnusedVideos(env, dayAgo);
  await env.DB.prepare('DELETE FROM comment_log WHERE created_at < ?').bind(dayAgo).run();
  await env.DB.prepare('DELETE FROM mail_log WHERE created_at < ?').bind(dayAgo).run();
  // Emails and addresses behind sign-in codes, only needed for the limits per hour.
  await env.DB.prepare('DELETE FROM login_tokens WHERE created_at < ?').bind(dayAgo).run();
  await env.DB.prepare('UPDATE guests SET ip_hash = NULL WHERE ip_hash IS NOT NULL AND created_at < ?').bind(dayAgo).run();
  await env.DB.prepare('DELETE FROM site_codes WHERE expires_at < ?').bind(new Date(now).toISOString()).run();
  await dropIdleAgents(env, now);
  return { threads, orphans: orphans.length };
}
