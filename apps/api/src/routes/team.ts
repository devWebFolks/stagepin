import { Hono } from 'hono';
import {
  InviteTokenSchema,
  type AcceptInviteResponse,
  type CreateInviteResponse,
  type InvitePreviewResponse,
  type ProjectInviteDTO,
  type ProjectMemberDTO,
  type ProjectTeamResponse,
} from '@stagepin/shared/schemas';
import { requireSession } from '../auth';
import { decryptText, encryptText, isoIn, nowIso, randomToken, sha256Hex } from '../crypto';
import type { AppEnv, Env, SessionUser } from '../env';
import { ApiFailure } from '../errors';
import type { Ctx } from '../http';
import { avatarPath, memberName } from '../profile';
import { requireOwnerProject, requireProjectAccess } from '../projects';

/** An invite link works once and for a week. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Pending invites per project, so a leaked session cannot mint links without end. */
const MAX_PENDING_INVITES = 20;

export const teamRoutes = new Hono<AppEnv>();

const session = (c: Ctx) => requireSession(c.env, c.req.header('Authorization'));
const param = (c: Ctx, name: string) => c.req.param(name) ?? '';

type MemberRow = {
  user_id: string;
  email: string;
  display_name: string | null;
  avatar_updated_at: string | null;
  role: 'owner' | 'member';
  joined_at: string;
};

async function loadTeam(env: Env, user: SessionUser, projectId: string, owner: boolean): Promise<ProjectTeamResponse> {
  // The owner is the workspace owner of the project; everyone else came in by invite.
  const { results: members } = await env.DB.prepare(
    `SELECT u.id AS user_id, u.email, u.display_name, u.avatar_updated_at, 'owner' AS role, p.created_at AS joined_at
       FROM projects p
       JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.role = 'owner'
       JOIN users u ON u.id = m.user_id
      WHERE p.id = ?
     UNION ALL
     SELECT u.id, u.email, u.display_name, u.avatar_updated_at, 'member', pm.created_at
       FROM project_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id = ?
     ORDER BY role DESC, joined_at ASC`,
  )
    .bind(projectId, projectId)
    .all<MemberRow>();

  let invites: ProjectInviteDTO[] = [];
  if (owner) {
    const { results } = await env.DB.prepare(
      `SELECT id, url_enc, created_at, expires_at FROM project_invites
        WHERE project_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
        ORDER BY created_at DESC`,
    )
      .bind(projectId, nowIso())
      .all<{ id: string; url_enc: string; created_at: string; expires_at: string }>();
    invites = await Promise.all(
      results.map(async (r) => ({
        id: r.id,
        url: await decryptText(r.url_enc, env.JWT_SECRET),
        createdAt: r.created_at,
        expiresAt: r.expires_at,
      })),
    );
  }

  return {
    members: members.map(
      (m): ProjectMemberDTO => ({
        userId: m.user_id,
        name: memberName(m.email, m.display_name),
        email: m.email,
        avatarUrl: avatarPath(m.user_id, m.avatar_updated_at),
        role: m.role,
        joinedAt: m.joined_at,
        me: m.user_id === user.userId,
      }),
    ),
    invites,
  };
}

// Everyone on the project sees who else is on it; only the owner sees pending invite links.
teamRoutes.get('/projects/:id/team', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  return c.json<ProjectTeamResponse>(await loadTeam(c.env, user, project.id, project.role === 'owner'));
});

teamRoutes.post('/projects/:id/invites', async (c) => {
  const user = await session(c);
  const project = await requireOwnerProject(c.env, user, param(c, 'id'));
  if (project.archivedAt) throw new ApiFailure('validation', 'Restore the project before inviting people');
  const pending = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM project_invites WHERE project_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?',
  )
    .bind(project.id, nowIso())
    .first<{ n: number }>();
  if (Number(pending?.n ?? 0) >= MAX_PENDING_INVITES) {
    throw new ApiFailure('rate_limited', 'Too many open invite links. Revoke some first.');
  }
  const token = randomToken();
  const id = crypto.randomUUID();
  const url = `${c.env.DASHBOARD_URL.replace(/\/$/, '')}/invite/${token}`;
  await c.env.DB.prepare(
    'INSERT INTO project_invites (id, project_id, token_hash, url_enc, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(id, project.id, await sha256Hex(token), await encryptText(url, c.env.JWT_SECRET), user.userId, isoIn(INVITE_TTL_MS))
    .run();
  const team = await loadTeam(c.env, user, project.id, true);
  const invite = team.invites.find((i) => i.id === id);
  if (!invite) throw new Error('Created invite missing');
  return c.json<CreateInviteResponse>({ invite, team }, 201);
});

teamRoutes.delete('/projects/:id/invites/:inviteId', async (c) => {
  const user = await session(c);
  const project = await requireOwnerProject(c.env, user, param(c, 'id'));
  await c.env.DB.prepare('UPDATE project_invites SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND project_id = ?')
    .bind(nowIso(), param(c, 'inviteId'), project.id)
    .run();
  return c.json<ProjectTeamResponse>(await loadTeam(c.env, user, project.id, true));
});

// The owner removes a member; a member may remove themselves ("Leave project").
teamRoutes.delete('/projects/:id/members/:userId', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const target = param(c, 'userId');
  if (project.role !== 'owner' && target !== user.userId) {
    throw new ApiFailure('forbidden', 'Only the project owner can remove people');
  }
  const res = await c.env.DB.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?')
    .bind(project.id, target)
    .run();
  if (!res.meta.changes) throw new ApiFailure('validation', 'That person is not an invited member of this project');
  if (target === user.userId) return c.body(null, 204);
  return c.json<ProjectTeamResponse>(await loadTeam(c.env, user, project.id, true));
});

type InviteRow = {
  id: string;
  project_id: string;
  project_name: string;
  workspace_id: string;
  archived_at: string | null;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  inviter_id: string;
  inviter_email: string;
  inviter_display_name: string | null;
  inviter_avatar_v: string | null;
};

async function findInvite(env: Env, rawToken: string): Promise<InviteRow | null> {
  const token = InviteTokenSchema.safeParse(rawToken);
  if (!token.success) return null;
  return env.DB.prepare(
    `SELECT i.id, i.project_id, p.name AS project_name, p.workspace_id, p.archived_at, i.expires_at, i.accepted_at, i.revoked_at,
            u.id AS inviter_id, u.email AS inviter_email, u.display_name AS inviter_display_name, u.avatar_updated_at AS inviter_avatar_v
       FROM project_invites i
       JOIN projects p ON p.id = i.project_id
       JOIN users u ON u.id = i.created_by
      WHERE i.token_hash = ?`,
  )
    .bind(await sha256Hex(token.data))
    .first<InviteRow>();
}

function inviteStatus(row: InviteRow): InvitePreviewResponse['status'] {
  if (row.revoked_at || row.archived_at) return 'revoked';
  if (row.accepted_at) return 'used';
  if (row.expires_at <= nowIso()) return 'expired';
  return 'valid';
}

// Public: the invite page shows the project and who invited, before sign-in.
teamRoutes.get('/invites/:token', async (c) => {
  const row = await findInvite(c.env, param(c, 'token'));
  if (!row) throw new ApiFailure('validation', 'This invite link is not valid');
  return c.json<InvitePreviewResponse>({
    projectName: row.project_name,
    inviterName: memberName(row.inviter_email, row.inviter_display_name),
    inviterAvatar: avatarPath(row.inviter_id, row.inviter_avatar_v),
    status: inviteStatus(row),
  });
});

teamRoutes.post('/invites/:token/accept', async (c) => {
  const user = await session(c);
  const row = await findInvite(c.env, param(c, 'token'));
  if (!row) throw new ApiFailure('validation', 'This invite link is not valid');
  // The owner (or someone already on the project) opening the link just lands on the project.
  if (row.workspace_id === user.workspaceId) return c.json<AcceptInviteResponse>({ projectId: row.project_id });
  const already = await c.env.DB.prepare('SELECT 1 AS ok FROM project_members WHERE project_id = ? AND user_id = ?')
    .bind(row.project_id, user.userId)
    .first<{ ok: number }>();
  if (already) return c.json<AcceptInviteResponse>({ projectId: row.project_id });

  const status = inviteStatus(row);
  if (status !== 'valid') {
    const reason = {
      used: 'This invite link was already used. Ask for a new one.',
      expired: 'This invite link has expired. Ask for a new one.',
      revoked: 'This invite link was revoked.',
    }[status];
    throw new ApiFailure('validation', reason);
  }
  // Claim the link first, so two people opening it at once cannot both join.
  const claimed = await c.env.DB.prepare(
    'UPDATE project_invites SET accepted_by = ?, accepted_at = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL',
  )
    .bind(user.userId, nowIso(), row.id)
    .run();
  if (!claimed.meta.changes) throw new ApiFailure('validation', 'This invite link was already used. Ask for a new one.');
  await c.env.DB.prepare('INSERT INTO project_members (project_id, user_id, invited_by) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(row.project_id, user.userId, row.inviter_id)
    .run();
  return c.json<AcceptInviteResponse>({ projectId: row.project_id });
});
