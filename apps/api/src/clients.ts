import type { Env, Project } from './env';

export type ClientProfile = { displayName: string; email: string | null };

/**
 * Saves a guest's name and email. The email (already lower-cased) finds or creates the
 * client profile in the project's workspace, so the same client on another browser, device
 * or review link becomes one person rather than a copy. The newest name wins and is written
 * to every browser session and earlier comment of that client.
 *
 * Without an email (a widget cached from before emails were asked for) a guest that already
 * belongs to a client renames that client; any other guest only renames itself.
 */
export async function saveClientProfile(
  env: Env,
  project: Project,
  guestId: string,
  displayName: string,
  email: string | undefined,
): Promise<ClientProfile> {
  let clientId: string | null = null;
  let clientEmail: string | null = null;

  if (email) {
    const row = await env.DB.prepare(
      `INSERT INTO clients (id, workspace_id, email, display_name) VALUES (?, ?, ?, ?)
       ON CONFLICT (workspace_id, email) DO UPDATE SET display_name = excluded.display_name, updated_at = iso_now()
       RETURNING id`,
    )
      .bind(crypto.randomUUID(), project.workspaceId, email, displayName)
      .first<{ id: string }>();
    if (!row) throw new Error('Client upsert returned no row');
    clientId = row.id;
    clientEmail = email;
  } else {
    const row = await env.DB.prepare(
      'SELECT clients.id, clients.email FROM guests JOIN clients ON clients.id = guests.client_id WHERE guests.id = ?',
    )
      .bind(guestId)
      .first<{ id: string; email: string }>();
    if (row) {
      clientId = row.id;
      clientEmail = row.email;
      await env.DB.prepare('UPDATE clients SET display_name = ?, updated_at = iso_now() WHERE id = ?').bind(displayName, clientId).run();
    }
  }

  if (!clientId) {
    await env.DB.batch([
      env.DB.prepare('UPDATE guests SET display_name = ? WHERE id = ?').bind(displayName, guestId),
      env.DB.prepare('UPDATE comments SET author_name = ? WHERE author_guest_id = ?').bind(displayName, guestId),
    ]);
    return { displayName, email: null };
  }

  await env.DB.batch([
    // This browser session joins the client (or moves to another one after an email change).
    env.DB.prepare('UPDATE guests SET client_id = ?, email = ? WHERE id = ?').bind(clientId, clientEmail, guestId),
    env.DB.prepare('UPDATE guests SET display_name = ? WHERE client_id = ?').bind(displayName, clientId),
    // Comments keep a snapshot of the author's name; a renamed client is renamed everywhere.
    env.DB.prepare(
      'UPDATE comments SET author_name = ? WHERE author_guest_id IN (SELECT id FROM guests WHERE client_id = ?)',
    ).bind(displayName, clientId),
  ]);
  return { displayName, email: clientEmail };
}
