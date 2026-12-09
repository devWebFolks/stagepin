import { ApiFailure } from './errors';
import type { Env, Principal, Project } from './env';

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function bearer(header: string | undefined): string | null {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

/**
 * Resolves the caller. M0 supports only the static dev token; member and guest JWTs
 * replace it in M1.
 */
export function authenticate(env: Env, authorization: string | undefined): Principal {
  const token = bearer(authorization);
  if (!token) throw new ApiFailure('unauthorized', 'Missing bearer token');
  if (env.DEV_TOKEN && env.DEV_TOKEN_USER_ID && timingSafeEqual(token, env.DEV_TOKEN)) {
    return { kind: 'member', userId: env.DEV_TOKEN_USER_ID };
  }
  throw new ApiFailure('unauthorized', 'Invalid token');
}

/** Every read and write checks project membership. Returns the author name to snapshot. */
export async function requireProjectAccess(env: Env, principal: Principal, project: Project): Promise<{ authorName: string }> {
  const row = await env.DB.prepare(
    `SELECT users.email AS email FROM workspace_members
       JOIN users ON users.id = workspace_members.user_id
      WHERE workspace_members.workspace_id = ? AND workspace_members.user_id = ?`,
  )
    .bind(project.workspaceId, principal.userId)
    .first<{ email: string }>();
  if (!row) throw new ApiFailure('forbidden', 'No access to this project');
  return { authorName: row.email.split('@')[0] ?? row.email };
}
