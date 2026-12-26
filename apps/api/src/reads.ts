import type { MarkReadInput } from '@stagepin/shared/schemas';
import type { Author } from './comments';
import type { Env } from './env';

// What each person has read. A thread is unread for someone when another person wrote in it
// after the message they had read last, see comment_reads.

/** The ids a person's marks may be under; the first is where new ones go. A client keeps those from before their email. */
export function readerIds(viewer: Author): [string, string] {
  if ('userId' in viewer) return [viewer.userId, viewer.userId];
  return [viewer.clientId ?? viewer.guestId, viewer.guestId];
}

/** For a SELECT from comments: up to when the reader has read the row's thread. Takes the placeholders of both ids. */
export const readUntil = (first: string, second: string) => `(SELECT GREATEST(p.reads_since,
    (SELECT MAX(cr.read_at) FROM comment_reads cr WHERE cr.comment_id = COALESCE(comments.parent_id, comments.id) AND cr.reader_id IN (${first}, ${second})))
     FROM projects p WHERE p.id = comments.project_id) AS read_until`;

/** Unread threads on every page but this one. */
export async function countUnreadElsewhere(env: Env, projectId: string, pagePath: string, viewer: Author): Promise<number> {
  const [reader, guest] = readerIds(viewer);
  // The same as isMine(): what this person wrote is never news to them.
  const mine =
    'userId' in viewer
      ? 'm.author_user_id IS NOT DISTINCT FROM ?1'
      : viewer.verified
        ? 'm.author_guest_id IN (SELECT id FROM guests WHERE id = ?2 OR client_id = ?1)'
        : 'm.author_guest_id IS NOT DISTINCT FROM ?2';
  const row = await env.DB.prepare(
    `SELECT COUNT(DISTINCT COALESCE(m.parent_id, m.id)) AS n
       FROM comments m JOIN projects p ON p.id = m.project_id
      WHERE m.project_id = ?3 AND m.page_path <> ?4 AND (${mine}) IS NOT TRUE
        AND m.created_at > GREATEST(p.reads_since,
            (SELECT MAX(cr.read_at) FROM comment_reads cr WHERE cr.comment_id = COALESCE(m.parent_id, m.id) AND cr.reader_id IN (?1, ?2)))`,
  )
    .bind(reader, guest, projectId, pagePath)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Marks one thread of the project as read, or all of them. Never takes a later mark back, nor marks what is yet to come. */
export async function markRead(env: Env, projectId: string, viewer: Author, input: MarkReadInput): Promise<void> {
  const [reader] = readerIds(viewer);
  const one = 'id' in input;
  await env.DB.prepare(
    `INSERT INTO comment_reads (comment_id, reader_id, read_at)
     SELECT id, ?1, ${one ? 'LEAST(?4, iso_now())' : 'iso_now()'} FROM comments
      WHERE project_id = ?2 AND parent_id IS NULL${one ? ' AND id = ?3' : ''}
     ON CONFLICT (comment_id, reader_id) DO UPDATE SET read_at = GREATEST(comment_reads.read_at, excluded.read_at)`,
  )
    .bind(reader, projectId, ...(one ? [input.id, new Date(input.until).toISOString()] : []))
    .run();
}
