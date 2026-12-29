import { BRAND } from '@stagepin/shared/brand';
import { canManage, type ProjectRole } from '@stagepin/shared/roles';
import type { CreateInviteResponse, ProjectInviteDTO, ProjectMemberDTO, ProjectTeamResponse } from '@stagepin/shared/schemas';
import { decryptText, encryptText, isoIn, nowIso, randomToken, sha256Hex } from './crypto';
import type { Env } from './env';
import { ApiFailure } from './errors';
import { lockStatement, reserveNotice } from './limits';
import { NO_PEOPLE_ROOM, peopleLock, personRoom } from './plans';
import { sendMail } from './mail';
import { oneLine } from './people';
import { avatarPath, memberName } from './profile';

/** An invite link works once and for a week. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Pending invites per project, so a leaked session cannot mint links without end. */
const MAX_PENDING_INVITES = 20;
/** People offered in the Share dialog. */
const MAX_SUGGESTIONS = 3;
/** Invites one person can email in an hour, revoked ones included: not a way to send spam. */
export const INVITE_MAILS_PER_HOUR = 20;

type MemberRow = {
  user_id: string;
  email: string;
  display_name: string | null;
  avatar_updated_at: string | null;
  role: ProjectRole;
  joined_at: string;
};

/** Who is on the project. Who manages it sees every invite not used yet, a member the ones they sent. */
export async function loadTeam(env: Env, userId: string, projectId: string): Promise<ProjectTeamResponse> {
  // The owner is the workspace owner of the project; everyone else came in by invite.
  const { results } = await env.DB.prepare(
    `SELECT * FROM (
     SELECT u.id AS user_id, u.email, u.display_name, u.avatar_updated_at, 'owner' AS role, p.created_at AS joined_at
       FROM projects p
       JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.role = 'owner'
       JOIN users u ON u.id = m.user_id
      WHERE p.id = ?
     UNION ALL
     SELECT u.id, u.email, u.display_name, u.avatar_updated_at, pm.role, pm.created_at
       FROM project_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id = ?) team
     ORDER BY role = 'owner' DESC, joined_at ASC`,
  )
    .bind(projectId, projectId)
    .all<MemberRow>();
  const members = results.map(
    (m): ProjectMemberDTO => ({
      userId: m.user_id,
      name: memberName(m.email, m.display_name),
      email: m.email,
      avatarUrl: avatarPath(m.user_id, m.avatar_updated_at),
      role: m.role,
      joinedAt: m.joined_at,
      me: m.user_id === userId,
    }),
  );

  const manages = members.some((m) => m.me && canManage(m.role));
  const pending = await env.DB.prepare(
    `SELECT id, email, url_enc, created_at, expires_at FROM project_invites
      WHERE project_id = ? AND email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
        ${manages ? '' : 'AND created_by = ?'}
      ORDER BY created_at DESC`,
  )
    .bind(projectId, nowIso(), ...(manages ? [] : [userId]))
    .all<{ id: string; email: string; url_enc: string; created_at: string; expires_at: string }>();
  const invites = await Promise.all(
    pending.results.map(
      async (r): Promise<ProjectInviteDTO> => ({
        id: r.id,
        email: r.email,
        url: await decryptText(r.url_enc, env.JWT_SECRET),
        createdAt: r.created_at,
        expiresAt: r.expires_at,
      }),
    ),
  );
  // People from the caller's own sites, the newest first, to add with one click.
  const known = await env.DB.prepare(
    `SELECT u.email, u.display_name FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       JOIN workspace_members w ON w.workspace_id = p.workspace_id AND w.role = 'owner' AND w.user_id = ?
       JOIN users u ON u.id = pm.user_id
      WHERE u.id NOT IN (SELECT user_id FROM project_members WHERE project_id = ?)
        AND lower(u.email) NOT IN (SELECT email FROM project_invites
              WHERE project_id = ? AND email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?)
      GROUP BY u.id, u.email, u.display_name ORDER BY MAX(pm.created_at) DESC LIMIT ?`,
  )
    .bind(userId, projectId, projectId, nowIso(), MAX_SUGGESTIONS + 1)
    .all<{ email: string; display_name: string | null }>();
  const suggestions = known.results
    .filter((u) => !members.some((m) => m.email === u.email))
    .slice(0, MAX_SUGGESTIONS)
    .map((u) => ({ name: memberName(u.email, u.display_name), email: u.email }));
  return { members, invites, suggestions };
}

/** "r***@acme.com": enough for the invited person to know which address it is. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

export function inviteMail(invite: { projectName: string; inviterName: string; url: string }): { subject: string; text: string } {
  const inviter = oneLine(invite.inviterName);
  const project = oneLine(invite.projectName);
  return {
    subject: `${inviter} invited you to ${project}`,
    text:
      `${inviter} invited you to the team of ${project} in ${BRAND.name}. You will see the comments people leave on the site, reply and resolve them.\n\n` +
      `Join the site:\n${invite.url}\n\nSign in with the email address this was sent to. The link works once and expires in 7 days. If you did not expect it, ignore this email.\n`,
  };
}

/**
 * Invites one address: only the account with it can use the link. Mail that cannot be sent is
 * reported, not thrown: the link works all the same and can be passed on by hand.
 */
export async function createInvite(
  env: Env,
  project: { id: string; name: string },
  userId: string,
  email: string,
): Promise<CreateInviteResponse> {
  const { members } = await loadTeam(env, userId, project.id);
  if (members.some((m) => m.email.toLowerCase() === email)) {
    throw new ApiFailure('validation', `${email} is already on the team`);
  }
  const sent = await env.DB.prepare(
    'SELECT COUNT(*)::int AS n FROM project_invites WHERE created_by = ? AND email IS NOT NULL AND created_at > ?',
  )
    .bind(userId, isoIn(-60 * 60 * 1000))
    .first<{ n: number }>();
  if ((sent?.n ?? 0) >= INVITE_MAILS_PER_HOUR) throw new ApiFailure('rate_limited', 'Too many invites. Try again in an hour.');
  const pending = await env.DB.prepare(
    `SELECT COUNT(*)::int AS n FROM project_invites
      WHERE project_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? AND email <> ?`,
  )
    .bind(project.id, nowIso(), email)
    .first<{ n: number }>();
  if ((pending?.n ?? 0) >= MAX_PENDING_INVITES) {
    throw new ApiFailure('rate_limited', 'Too many open invites. Cancel some first.');
  }

  const token = randomToken();
  const id = crypto.randomUUID();
  const url = `${env.DASHBOARD_URL.replace(/\/$/, '')}/invite/${token}`;
  const insert = env.DB.prepare(
    `INSERT INTO project_invites (id, project_id, token_hash, url_enc, created_by, expires_at, email)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE ${personRoom('(SELECT workspace_id FROM projects WHERE id = ?2)', '?7', '?8')} RETURNING id`,
  ).bind(id, project.id, await sha256Hex(token), await encryptText(url, env.JWT_SECRET), userId, isoIn(INVITE_TTL_MS), email, nowIso());
  // A second invite to the same address takes the place of the first.
  const replace = env.DB.prepare(
    `UPDATE project_invites SET revoked_at = ?1 WHERE project_id = ?2 AND email = ?3 AND accepted_at IS NULL AND revoked_at IS NULL
        AND id <> ?4 AND EXISTS (SELECT 1 FROM project_invites made WHERE made.id = ?4)`,
  ).bind(nowIso(), project.id, email, id);
  const [, saved] = await env.DB.batch([lockStatement(env, peopleLock(project.id)), insert, replace]);
  if (!saved?.results.length) throw new ApiFailure('validation', NO_PEOPLE_ROOM);

  let emailed = false;
  const inviterName = members.find((m) => m.me)?.name ?? BRAND.name;
  try {
    if (!(await reserveNotice(env, project.id))) throw new Error('daily mail limit reached');
    await sendMail(env, { to: [email], ...inviteMail({ projectName: project.name, inviterName, url }) });
    emailed = true;
  } catch (error) {
    console.error('[invite] email failed', error);
  }
  const team = await loadTeam(env, userId, project.id);
  const invite = team.invites.find((i) => i.id === id);
  if (!invite) throw new Error('Created invite missing');
  return { invite, team, emailed };
}
