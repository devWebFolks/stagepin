import { Hono } from 'hono';
import { canManage } from '@stagepin/shared/roles';
import {
  CreateInviteSchema,
  InviteTokenSchema,
  UpdateMemberSchema,
  type AcceptInviteResponse,
  type CreateInviteResponse,
  type InvitePreviewResponse,
  type ProjectTeamResponse,
} from '@stagepin/shared/schemas';
import { findSession, requireSession, requireSiteSession } from '../auth';
import { nowIso, sha256Hex } from '../crypto';
import type { AppEnv, Env } from '../env';
import { ApiFailure } from '../errors';
import { parse, readJson, type Ctx } from '../http';
import { avatarPath, memberName } from '../profile';
import { requireManagedProject, requireProjectAccess } from '../projects';
import { createInvite, loadTeam, maskEmail } from '../team';

export const teamRoutes = new Hono<AppEnv>();

const session = (c: Ctx) => requireSession(c.env, c.req.header('Authorization'));
const param = (c: Ctx, name: string) => c.req.param(name) ?? '';

// Everyone on the project sees who else is on it; a member sees only the invites they sent.
teamRoutes.get('/projects/:id/team', async (c) => {
  const user = await requireSiteSession(c.env, c.req.header('Authorization'), param(c, 'id'));
  return c.json<ProjectTeamResponse>(await loadTeam(c.env, user.userId, param(c, 'id')));
});

// Anyone on the project invites, by email.
teamRoutes.post('/projects/:id/invites', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const { email } = parse(CreateInviteSchema, await readJson(c));
  if (project.archivedAt) throw new ApiFailure('validation', 'Restore the site before you invite people');
  return c.json<CreateInviteResponse>(await createInvite(c.env, project, user.userId, email), 201);
});

// Who manages the site revokes any invite, a member the ones they sent.
teamRoutes.delete('/projects/:id/invites/:inviteId', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const manages = canManage(project.role);
  await c.env.DB.prepare(
    `UPDATE project_invites SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND project_id = ? ${manages ? '' : 'AND created_by = ?'}`,
  )
    .bind(nowIso(), param(c, 'inviteId'), project.id, ...(manages ? [] : [user.userId]))
    .run();
  return c.json<ProjectTeamResponse>(await loadTeam(c.env, user.userId, project.id));
});

// What an invited person may do. The owner is not among the members, so nobody can change or remove them.
teamRoutes.patch('/projects/:id/members/:userId', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  const { role } = parse(UpdateMemberSchema, await readJson(c));
  const res = await c.env.DB.prepare('UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?')
    .bind(role, project.id, param(c, 'userId'))
    .run();
  if (!res.meta.changes) throw new ApiFailure('validation', 'This person is no longer on the team');
  return c.json<ProjectTeamResponse>(await loadTeam(c.env, user.userId, project.id));
});

// Who manages the site removes a member; a member may remove themselves ("Leave project").
teamRoutes.delete('/projects/:id/members/:userId', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const target = param(c, 'userId');
  if (!canManage(project.role) && target !== user.userId) {
    throw new ApiFailure('forbidden', 'You need full access to this site to remove people');
  }
  const res = await c.env.DB.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?')
    .bind(project.id, target)
    .run();
  if (!res.meta.changes) throw new ApiFailure('validation', 'This person is no longer on the team');
  // Their open invites go too, or a link they kept would let them back in.
  await c.env.DB.prepare(
    'UPDATE project_invites SET revoked_at = ? WHERE project_id = ? AND created_by = ? AND accepted_at IS NULL AND revoked_at IS NULL',
  )
    .bind(nowIso(), project.id, target)
    .run();
  if (target === user.userId) return c.body(null, 204);
  return c.json<ProjectTeamResponse>(await loadTeam(c.env, user.userId, project.id));
});

type InviteRow = {
  id: string;
  /** Null for links from when they could be made for nobody in particular. */
  email: string | null;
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
    `SELECT i.id, i.email, i.project_id, p.name AS project_name, p.workspace_id, p.archived_at, i.expires_at, i.accepted_at, i.revoked_at,
            u.id AS inviter_id, u.email AS inviter_email, u.display_name AS inviter_display_name, u.avatar_updated_at AS inviter_avatar_v
       FROM project_invites i
       JOIN projects p ON p.id = i.project_id
       JOIN users u ON u.id = i.created_by
      WHERE i.token_hash = ?`,
  )
    .bind(await sha256Hex(token.data))
    .first<InviteRow>();
}

/** An invite is for the account with its address, however the letters are typed. */
const isFor = (row: InviteRow, email: string) => row.email?.toLowerCase() === email.toLowerCase();

function inviteStatus(row: InviteRow): InvitePreviewResponse['status'] {
  if (row.revoked_at || row.archived_at) return 'revoked';
  if (row.accepted_at) return 'used';
  // A link made for nobody in particular would let anyone in who holds it.
  if (!row.email) return 'revoked';
  if (row.expires_at <= nowIso()) return 'expired';
  return 'valid';
}

// Public: the invite page shows the project and who invited, before sign-in.
teamRoutes.get('/invites/:token', async (c) => {
  const row = await findInvite(c.env, param(c, 'token'));
  if (!row) throw new ApiFailure('validation', 'This invite link is not valid');
  const user = await findSession(c.env, c.req.header('Authorization'));
  return c.json<InvitePreviewResponse>({
    projectName: row.project_name,
    email: row.email ? maskEmail(row.email) : '',
    forMe: user && isFor(row, user.email),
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
      revoked: 'This invite link is no longer active. Ask for a new one.',
    }[status];
    throw new ApiFailure('validation', reason);
  }
  if (!row.email || !isFor(row, user.email)) {
    throw new ApiFailure('forbidden', `This invite is for ${maskEmail(row.email ?? '')}. Sign in with that email.`);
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
