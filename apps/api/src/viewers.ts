import type { ViewerDTO } from '@stagepin/shared/schemas';
import type { Env, WidgetPrincipal } from './env';
import { avatarPath, memberName } from './profile';

/** The widget reports in every 30 seconds; two missed reports mean the person has left. */
const ONLINE_MS = 75 * 1000;
/** Rows read: one client may have several browser sessions, which are merged below. */
const MAX_ROWS = 200;
const MAX_VIEWERS = 30;

/** Records that the caller has the site open right now. */
export async function markViewing(env: Env, principal: WidgetPrincipal, now = Date.now()): Promise<void> {
  const isMember = principal.kind === 'member';
  const id = isMember ? principal.userId : principal.guestId;
  await env.DB.prepare(
    `INSERT INTO viewers (project_id, viewer_id, user_id, guest_id, seen_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (project_id, viewer_id) DO UPDATE SET seen_at = excluded.seen_at`,
  )
    .bind(principal.projectId, id, isMember ? id : null, isMember ? null : id, new Date(now).toISOString())
    .run();
}

type ViewerRow = {
  user_id: string | null;
  guest_key: string | null;
  guest_name: string | null;
  email: string | null;
  display_name: string | null;
  avatar_updated_at: string | null;
  seen_at: string;
};

/**
 * Everyone who has opened the project, most recent first, once each: a client's browsers
 * and devices count as one person. Someone who never gave a name is listed only while they
 * are here. No email leaves the API, because clients see this list too.
 */
export async function listViewers(env: Env, principal: WidgetPrincipal, now = Date.now()): Promise<ViewerDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT v.user_id, v.seen_at, COALESCE(g.client_id, g.id) AS guest_key,
            COALESCE(cl.display_name, g.display_name) AS guest_name,
            u.email, u.display_name, u.avatar_updated_at
       FROM viewers v
       LEFT JOIN users u ON u.id = v.user_id
       LEFT JOIN guests g ON g.id = v.guest_id
       LEFT JOIN clients cl ON cl.id = g.client_id
      WHERE v.project_id = ?
      ORDER BY v.seen_at DESC
      LIMIT ${MAX_ROWS}`,
  )
    .bind(principal.projectId)
    .all<ViewerRow>();
  const me = principal.kind === 'member' ? principal.userId : (principal.clientId ?? principal.guestId);
  const onlineSince = new Date(now - ONLINE_MS).toISOString();

  const people = new Map<string, ViewerDTO>();
  for (const row of results) {
    const id = row.user_id ?? row.guest_key;
    if (!id || people.has(id)) continue;
    const name = row.user_id ? memberName(row.email ?? '', row.display_name) : row.guest_name;
    const online = row.seen_at >= onlineSince;
    if (!name && !online) continue;
    people.set(id, {
      id,
      name,
      avatarUrl: avatarPath(row.user_id, row.avatar_updated_at),
      isMember: row.user_id !== null,
      isYou: id === me,
      online,
      seenAt: row.seen_at,
    });
  }
  return [...people.values()].slice(0, MAX_VIEWERS);
}
