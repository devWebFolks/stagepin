import { ApiFailure } from './errors';
import type { MemberTokenResponse } from '@stagepin/shared/schemas';
import { loadProfile, memberName } from './profile';
import { sha256Hex, signJwt, verifyJwt } from './crypto';
import type { Env, Project, SessionUser, WidgetPrincipal } from './env';

export const MEMBER_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
export const GUEST_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function secret(env: Env): string {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 chars');
  return env.JWT_SECRET;
}

function bearer(header: string | undefined): string | null {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

// ---- Widget JWTs ----

export async function issueMemberToken(env: Env, userId: string, projectId: string, sessionId: string): Promise<{ token: string; exp: number }> {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + MEMBER_TOKEN_TTL_MS / 1000;
  return { token: await signJwt({ kind: 'member', sub: userId, pid: projectId, sid: sessionId, iat, exp }, secret(env)), exp };
}

/** What the widget keeps after a member signs in: the token, and the profile to greet them with. */
export async function memberSession(env: Env, userId: string, projectId: string, sessionId: string): Promise<MemberTokenResponse> {
  const { token, exp } = await issueMemberToken(env, userId, projectId, sessionId);
  const profile = await loadProfile(env, userId);
  return {
    token,
    expiresAt: new Date(exp * 1000).toISOString(),
    ...(profile ? { displayName: memberName(profile.email, profile.displayName), avatarUrl: profile.avatarUrl } : {}),
  };
}

export async function issueGuestToken(env: Env, guestId: string, projectId: string, reviewLinkId: string): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + GUEST_TOKEN_TTL_MS / 1000;
  return signJwt({ kind: 'guest', sub: guestId, pid: projectId, rlid: reviewLinkId, iat, exp }, secret(env));
}

/**
 * Resolves the widget caller and checks it belongs to `project`. Members must still be
 * in the project's workspace; guests need a review link that is not revoked.
 */
export async function authenticateWidget(env: Env, authorization: string | undefined, project: Project): Promise<WidgetPrincipal> {
  const token = bearer(authorization);
  if (!token) throw new ApiFailure('unauthorized', 'Missing bearer token');
  const claims = await verifyJwt(token, secret(env));
  if (!claims || typeof claims.sub !== 'string' || typeof claims.pid !== 'string') {
    throw new ApiFailure('unauthorized', 'Invalid or expired token');
  }
  // A token for project A never reads project B.
  if (claims.pid !== project.id) throw new ApiFailure('forbidden', 'Token is for another project');

  if (claims.kind === 'member') {
    // The token lies in the site's own storage, where the site's scripts can read it, so it ends
    // with the dashboard session it came from: signing out there makes a copied one worthless.
    const row =
      typeof claims.sid === 'string' &&
      (await env.DB.prepare(
        `SELECT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = sessions.user_id)
             OR EXISTS (SELECT 1 FROM project_members WHERE project_id = ? AND user_id = sessions.user_id) AS allowed
           FROM sessions WHERE id = ? AND user_id = ? AND expires_at > ?`,
      )
        .bind(project.workspaceId, project.id, claims.sid, claims.sub, new Date().toISOString())
        .first<{ allowed: boolean }>());
    if (!row) throw new ApiFailure('unauthorized', 'Sign in again');
    if (!row.allowed) throw new ApiFailure('forbidden', 'You have no access to this site');
    return { kind: 'member', userId: claims.sub, projectId: project.id };
  }

  if (claims.kind === 'guest' && typeof claims.rlid === 'string') {
    const row = await env.DB.prepare(
      `SELECT review_links.revoked_at AS revoked_at, guests.client_id AS client_id, guests.email_verified AS email_verified FROM guests
         JOIN review_links ON review_links.id = guests.review_link_id
        WHERE guests.id = ? AND guests.review_link_id = ? AND guests.project_id = ?`,
    )
      .bind(claims.sub, claims.rlid, project.id)
      .first<{ revoked_at: string | null; client_id: string | null; email_verified: boolean }>();
    if (!row) throw new ApiFailure('unauthorized', 'Unknown guest');
    if (row.revoked_at) throw new ApiFailure('link_revoked', 'This review link was revoked');
    return { kind: 'guest', guestId: claims.sub, projectId: project.id, reviewLinkId: claims.rlid, clientId: row.client_id, verified: row.email_verified };
  }

  throw new ApiFailure('unauthorized', 'Invalid token');
}

/**
 * Display name snapshot for a new comment, and a client's email for the team's alerts
 * (null for members). Guests must have set a name first.
 */
export async function authorIdentity(env: Env, principal: WidgetPrincipal): Promise<{ name: string; email: string | null }> {
  if (principal.kind === 'member') {
    const row = await env.DB.prepare('SELECT email, display_name FROM users WHERE id = ?')
      .bind(principal.userId)
      .first<{ email: string; display_name: string | null }>();
    if (!row) throw new ApiFailure('unauthorized', 'Unknown user');
    return { name: memberName(row.email, row.display_name), email: null };
  }
  const row = await env.DB.prepare(
    `SELECT COALESCE(clients.display_name, guests.display_name) AS display_name, clients.email AS email
       FROM guests LEFT JOIN clients ON clients.id = guests.client_id
      WHERE guests.id = ?`,
  )
    .bind(principal.guestId)
    .first<{ display_name: string | null; email: string | null }>();
  if (!row?.display_name) throw new ApiFailure('validation', 'Add your name before you comment');
  return { name: row.display_name, email: row.email };
}

// ---- Dashboard session ----
// The dashboard (GitHub Pages) and the API (Supabase) are different sites, so a cookie
// would not be sent. The dashboard keeps the opaque session token and sends it as a
// bearer token. Only its SHA-256 is stored.

export function bearerToken(authorization: string | undefined): string | null {
  return bearer(authorization);
}

export async function findSession(env: Env, authorization: string | undefined): Promise<SessionUser | null> {
  const token = bearer(authorization);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT sessions.id AS session_id, users.id AS user_id, users.email AS email,
            workspace_members.workspace_id AS workspace_id
       FROM sessions
       JOIN users ON users.id = sessions.user_id
       JOIN workspace_members ON workspace_members.user_id = users.id AND workspace_members.role = 'owner'
      WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
  )
    .bind(await sha256Hex(token), new Date().toISOString())
    .first<{ session_id: string; user_id: string; email: string; workspace_id: string }>();
  if (!row) return null;
  return { sessionId: row.session_id, userId: row.user_id, email: row.email, workspaceId: row.workspace_id };
}

/**
 * The signed-in person, checked to be on the team of the site: their own workspace's or one
 * they were invited into. One query, for routes that need nothing else about the site.
 */
export async function requireSiteSession(env: Env, authorization: string | undefined, projectId: string): Promise<SessionUser> {
  const token = bearer(authorization);
  const row =
    token &&
    (await env.DB.prepare(
      `SELECT sessions.id AS session_id, users.id AS user_id, users.email AS email, wm.workspace_id AS workspace_id,
              EXISTS (SELECT 1 FROM projects
                       WHERE projects.id = ? AND (projects.workspace_id = wm.workspace_id
                          OR projects.id IN (SELECT project_id FROM project_members WHERE user_id = users.id))) AS allowed
         FROM sessions
         JOIN users ON users.id = sessions.user_id
         JOIN workspace_members wm ON wm.user_id = users.id AND wm.role = 'owner'
        WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
    )
      .bind(projectId, await sha256Hex(token), new Date().toISOString())
      .first<{ session_id: string; user_id: string; email: string; workspace_id: string; allowed: boolean }>());
  if (!row) throw new ApiFailure('unauthorized', 'Sign in required');
  if (!row.allowed) throw new ApiFailure('forbidden', 'You have no access to this site');
  return { sessionId: row.session_id, userId: row.user_id, email: row.email, workspaceId: row.workspace_id };
}

export async function requireSession(env: Env, authorization: string | undefined): Promise<SessionUser> {
  const user = await findSession(env, authorization);
  if (!user) throw new ApiFailure('unauthorized', 'Sign in required');
  return user;
}
