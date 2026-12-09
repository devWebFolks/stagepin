import { BRAND } from '@stagepin/shared/brand';
import { ApiFailure } from './errors';
import { sha256Hex, signJwt, verifyJwt } from './crypto';
import type { Env, Project, SessionUser, WidgetPrincipal } from './env';

export const MEMBER_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
export const GUEST_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = `${BRAND.slug}_session`;

function secret(env: Env): string {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 chars');
  return env.JWT_SECRET;
}

function bearer(header: string | undefined): string | null {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

// ---- Widget JWTs ----

export async function issueMemberToken(env: Env, userId: string, projectId: string): Promise<{ token: string; exp: number }> {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + MEMBER_TOKEN_TTL_MS / 1000;
  return { token: await signJwt({ kind: 'member', sub: userId, pid: projectId, iat, exp }, secret(env)), exp };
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
    const member = await env.DB.prepare(
      'SELECT 1 AS ok FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
    )
      .bind(project.workspaceId, claims.sub)
      .first<{ ok: number }>();
    if (!member) throw new ApiFailure('forbidden', 'No access to this project');
    return { kind: 'member', userId: claims.sub, projectId: project.id };
  }

  if (claims.kind === 'guest' && typeof claims.rlid === 'string') {
    const row = await env.DB.prepare(
      `SELECT review_links.revoked_at AS revoked_at FROM guests
         JOIN review_links ON review_links.id = guests.review_link_id
        WHERE guests.id = ? AND guests.review_link_id = ? AND guests.project_id = ?`,
    )
      .bind(claims.sub, claims.rlid, project.id)
      .first<{ revoked_at: string | null }>();
    if (!row) throw new ApiFailure('unauthorized', 'Unknown guest');
    if (row.revoked_at) throw new ApiFailure('link_revoked', 'This review link was revoked');
    return { kind: 'guest', guestId: claims.sub, projectId: project.id, reviewLinkId: claims.rlid };
  }

  throw new ApiFailure('unauthorized', 'Invalid token');
}

/** Display name snapshot for a new comment. Guests must have set one first. */
export async function authorName(env: Env, principal: WidgetPrincipal): Promise<string> {
  if (principal.kind === 'member') {
    const row = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(principal.userId).first<{ email: string }>();
    if (!row) throw new ApiFailure('unauthorized', 'Unknown user');
    return row.email.split('@')[0] ?? row.email;
  }
  const row = await env.DB.prepare('SELECT display_name FROM guests WHERE id = ?')
    .bind(principal.guestId)
    .first<{ display_name: string | null }>();
  if (!row?.display_name) throw new ApiFailure('validation', 'Set a display name before commenting');
  return row.display_name;
}

// ---- Dashboard session cookie ----

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export async function findSession(env: Env, cookieHeader: string | undefined): Promise<SessionUser | null> {
  const token = readCookie(cookieHeader, SESSION_COOKIE);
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

export async function requireSession(env: Env, cookieHeader: string | undefined): Promise<SessionUser> {
  const user = await findSession(env, cookieHeader);
  if (!user) throw new ApiFailure('unauthorized', 'Sign in required');
  return user;
}
