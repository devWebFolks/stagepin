import { AUTO_ARCHIVE_DAYS } from '@stagepin/shared/schemas';
import type { Env } from './env';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily job: archives the sites nobody has used for AUTO_ARCHIVE_DAYS, so that a widget left in
 * the code of a finished site stops asking the API. Use is the widget starting for the team or a
 * guest, a comment or a reply; a new or restored site counts from that day.
 */
export async function archiveUnused(env: Env, now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare(
    `UPDATE projects SET archived_at = ?, auto_archived = TRUE
      WHERE archived_at IS NULL
        AND GREATEST(created_at, widget_seen_at, restored_at,
              (SELECT MAX(created_at) FROM comments WHERE comments.project_id = projects.id)) < ?
      RETURNING id`,
  )
    .bind(new Date(now).toISOString(), new Date(now - AUTO_ARCHIVE_DAYS * DAY_MS).toISOString())
    .all<{ id: string }>();
  return results.length;
}
