import { BRAND } from '@stagepin/shared/brand';
import { FREE_LIMITS, type Plan } from '@stagepin/shared/plans';
import type { PlanInfo, PlanRequestDTO } from '@stagepin/shared/schemas';
import { nowIso, randomToken, sha256Hex } from './crypto';
import type { Env, SessionUser } from './env';
import { ApiFailure } from './errors';
import { sendMail } from './mail';
import { oneLine } from './people';
import { memberName } from './profile';
import { loadUsage } from './usage';

// Who is on which plan, what Free has room for, and the way from Free to Unlimited: a request
// that goes to the owner of the product by email, and a link in it that approves it.

export const NO_SITE_ROOM = `The Free plan has room for ${FREE_LIMITS.sites} active site. Archive it first, or request Unlimited on the Plan page.`;
export const NO_PEOPLE_ROOM = `The Free plan has room for ${FREE_LIMITS.people} people in the team, its owner and open invites included. The site's owner can request Unlimited on the Plan page.`;
export const NO_FILE_ROOM = `There is no room for more files on this site. Its owner can request more on the Plan page.`;

/** Locks that keep two requests at once from both taking the last place. */
export const sitesLock = (workspaceId: string) => `sites:${workspaceId}`;
export const peopleLock = (projectId: string) => `people:${projectId}`;

/** SQL that holds while the workspace may have one more active site. `ws` is where its id comes from. */
export const siteRoom = (ws: string) =>
  `((SELECT plan FROM workspaces WHERE id = ${ws}) <> 'free'
    OR (SELECT COUNT(*) FROM projects active WHERE active.workspace_id = ${ws} AND active.archived_at IS NULL) < ${FREE_LIMITS.sites})`;

/** The addresses of everyone in the team of the active sites, open invites included. An archived site's people cannot be managed, so they do not count. */
const people = (ws: string, now: string) =>
  `SELECT lower(u.email) AS email FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ${ws}
   UNION SELECT lower(u.email) FROM project_members pm JOIN projects p ON p.id = pm.project_id JOIN users u ON u.id = pm.user_id
          WHERE p.workspace_id = ${ws} AND p.archived_at IS NULL
   UNION SELECT lower(i.email) FROM project_invites i JOIN projects p ON p.id = i.project_id
          WHERE p.workspace_id = ${ws} AND p.archived_at IS NULL AND i.email IS NOT NULL
            AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ${now}`;

/** SQL that holds while the workspace has room for the person with this address, who may be on another of its sites already. */
export const personRoom = (ws: string, email: string, now: string) =>
  `((SELECT plan FROM workspaces WHERE id = ${ws}) <> 'free'
    OR (SELECT COUNT(*) FROM (${people(ws, now)}) team WHERE team.email <> lower(${email})) < ${FREE_LIMITS.people})`;

export async function planOf(env: Env, workspaceId: string): Promise<Plan> {
  const row = await env.DB.prepare('SELECT plan FROM workspaces WHERE id = ?').bind(workspaceId).first<{ plan: Plan }>();
  return row?.plan ?? 'free';
}

/** Throws when the files of a Free workspace would take more than it has. Archived sites count: their files are still stored. */
export async function requireFileRoom(env: Env, projectId: string, size: number): Promise<void> {
  const full = await env.DB.prepare(
    `SELECT 1 AS yes FROM projects p JOIN workspaces w ON w.id = p.workspace_id
      WHERE p.id = ? AND w.plan = 'free'
        AND (SELECT COALESCE(SUM(u.size), 0) FROM uploads u JOIN projects q ON q.id = u.project_id WHERE q.workspace_id = w.id) + ?::int > ${FREE_LIMITS.bytes}`,
  )
    .bind(projectId, size)
    .first<{ yes: number }>();
  if (full) throw new ApiFailure('validation', NO_FILE_ROOM);
}

/** For the Plan page: the plan, a request that waits, and how many people count for the limit. */
export async function loadPlan(env: Env, workspaceId: string): Promise<PlanInfo> {
  const row = await env.DB.prepare(
    `SELECT w.plan AS name, w.plan_since AS since,
            (SELECT created_at FROM plan_requests r WHERE r.workspace_id = w.id AND r.approved_at IS NULL) AS "requestedAt",
            (SELECT COUNT(*) FROM (${people('?1', '?2')}) team)::int AS people
       FROM workspaces w WHERE w.id = ?1`,
  )
    .bind(workspaceId, nowIso())
    .first<PlanInfo>();
  return row!;
}

/** Asks for Unlimited. Pressing the button twice sends one email. */
export async function requestPlan(env: Env, user: SessionUser, note: string): Promise<void> {
  if ((await planOf(env, user.workspaceId)) !== 'free') return;
  if (!env.PLAN_EMAIL) throw new ApiFailure('validation', 'Requests are closed at the moment. Try again later.');
  const token = randomToken();
  const id = crypto.randomUUID();
  const saved = await env.DB.prepare(
    `INSERT INTO plan_requests (id, workspace_id, user_id, note, token_hash) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id) WHERE approved_at IS NULL DO NOTHING RETURNING id`,
  )
    .bind(id, user.workspaceId, user.userId, note, await sha256Hex(token))
    .first<{ id: string }>();
  if (!saved) return;
  try {
    const request = await findPlanRequest(env, token);
    const url = `${env.DASHBOARD_URL.replace(/\/$/, '')}/approve-plan#token=${token}`;
    await sendMail(env, { to: [env.PLAN_EMAIL], replyTo: user.email, ...requestMail(request, url) });
  } catch (error) {
    // Nobody would ever see it, so the person can ask again.
    await env.DB.prepare('DELETE FROM plan_requests WHERE id = ?').bind(id).run();
    throw error;
  }
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function requestMail(r: PlanRequestDTO, url: string): { subject: string; text: string } {
  const name = oneLine(r.name);
  const note = oneLine(r.note);
  return {
    subject: `${name} asks for Unlimited`,
    text:
      `${name} (${r.email}) asks for the Unlimited plan in ${BRAND.name}.\n\n` +
      `In use now: ${count(r.sites, 'active site', 'active sites')}, ${count(r.people, 'person', 'people')}, ${count(r.comments, 'comment', 'comments')}.\n\n` +
      (note ? `Their note: ${note}\n\n` : '') +
      `Approve access:\n${url}\n\n` +
      `You confirm it on the page that opens. To say no, reply to this email: the answer goes to ${r.email}.\n`,
  };
}

/** The request behind the link in the email. */
export async function findPlanRequest(env: Env, token: string): Promise<PlanRequestDTO> {
  const row = await env.DB.prepare(
    `SELECT r.workspace_id, r.note, r.created_at, r.approved_at, u.email, u.display_name
       FROM plan_requests r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ?`,
  )
    .bind(await sha256Hex(token))
    .first<{ workspace_id: string; note: string; created_at: string; approved_at: string | null; email: string; display_name: string | null }>();
  if (!row) throw new ApiFailure('validation', 'This link is not valid');
  const [usage, plan] = await Promise.all([loadUsage(env, row.workspace_id), loadPlan(env, row.workspace_id)]);
  return {
    name: memberName(row.email, row.display_name),
    email: row.email,
    note: row.note,
    requestedAt: row.created_at,
    approvedAt: row.approved_at,
    sites: usage.activeSites,
    people: plan.people,
    comments: usage.comments,
  };
}

/** Opens Unlimited and tells the person. The link does this once: opened again, it only shows that it is done. */
export async function approvePlan(env: Env, token: string): Promise<PlanRequestDTO> {
  const now = nowIso();
  const row = await env.DB.prepare(
    `WITH approved AS (UPDATE plan_requests SET approved_at = ?1 WHERE token_hash = ?2 AND approved_at IS NULL RETURNING workspace_id)
     UPDATE workspaces SET plan = 'unlimited', plan_since = ?1 WHERE id IN (SELECT workspace_id FROM approved) RETURNING id`,
  )
    .bind(now, await sha256Hex(token))
    .first<{ id: string }>();
  const request = await findPlanRequest(env, token);
  if (row) {
    const url = `${env.DASHBOARD_URL.replace(/\/$/, '')}/projects`;
    await sendMail(env, {
      to: [request.email],
      subject: `You have Unlimited in ${BRAND.name}`,
      text: `Your request is approved. Add as many sites and people as you need.\n\nOpen ${BRAND.name}:\n${url}\n\nYou get this email because you asked for the Unlimited plan.\n`,
    }).catch((error) => console.error('[plan] email failed', error)); // the plan is open all the same
  }
  return request;
}
