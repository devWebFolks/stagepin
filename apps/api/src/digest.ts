import { BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';
import { sendMail } from './mail';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Comments listed in one email; the rest are counted. */
const LISTED = 10;
const EXCERPT = 280;

export type DigestItem = { author: string; body: string; pagePath: string; number: number; isReply: boolean };
/** A round a client approved, or whose approval they took back, since the last email. */
export type DigestApproval = { name: string; round: string; approved: boolean };
export type Digest = { projectId: string; projectName: string; items: DigestItem[]; approvals?: DigestApproval[] };

/** One line of text: what guests type must not shape the email around it. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

export function digestMail(digest: Digest, dashboardUrl: string): { subject: string; text: string } {
  const { items, approvals = [] } = digest;
  const name = oneLine(digest.projectName);
  const authors = [...new Set(items.map((i) => oneLine(i.author)))];
  const who = authors.length > 2 ? `${authors.slice(0, 2).join(', ')} and ${authors.length - 2} more` : authors.join(' and ');
  const what = items.length === 1 ? (items[0]?.isReply ? '1 new reply' : '1 new comment') : `${items.length} new comments`;
  const decisions = approvals.map((a) => `${oneLine(a.name)} ${a.approved ? 'approved' : 'withdrew the approval of'} ${oneLine(a.round)}`);
  const lines = items.slice(0, LISTED).map((i) => {
    const body = oneLine(i.body);
    const excerpt = body.length > EXCERPT ? `${body.slice(0, EXCERPT)}…` : body;
    return `${oneLine(i.author)} ${i.isReply ? 'replied in' : 'left'} #${i.number} on ${i.pagePath}\n${excerpt}`;
  });
  if (items.length > LISTED) lines.push(`And ${items.length - LISTED} more.`);
  return {
    // An approval is the bigger news, so it goes first.
    subject: `${name}: ${[...decisions, ...(items.length > 0 ? [`${what} from ${who}`] : [])].join(', ')}`,
    text: `${[...decisions.map((d) => `${d}.`), ...lines].join('\n\n')}\n\nOpen in ${BRAND.name}:\n${dashboardUrl}/projects/${digest.projectId}\n`,
  };
}

/**
 * Emails each workspace what guests wrote and approved in its projects since the last run: one email
 * per project, however many comments came in. Comments older than a day are left out, so
 * turning notifications on later does not send the whole history.
 */
export async function runDigest(env: Env, now = Date.now()): Promise<{ sent: number; failed: number }> {
  const until = new Date(now).toISOString();
  const floor = new Date(now - DAY_MS).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT p.id AS project_id, p.name AS project_name, p.workspace_id, c.author_name, c.body, c.page_path,
            c.parent_id, COALESCE(c.number, root.number) AS number
       FROM comments c
       JOIN projects p ON p.id = c.project_id
       LEFT JOIN comments root ON root.id = c.parent_id
      WHERE c.author_guest_id IS NOT NULL AND c.deleted_at IS NULL AND p.archived_at IS NULL
        AND c.created_at > ? AND c.created_at > COALESCE(p.notified_at, '') AND c.created_at <= ?
      ORDER BY p.id, c.created_at`,
  )
    .bind(floor, until)
    .all<{
      project_id: string;
      project_name: string;
      workspace_id: string;
      author_name: string;
      body: string;
      page_path: string;
      parent_id: string | null;
      number: number;
    }>();

  const digests = new Map<string, Digest & { workspaceId: string }>();
  for (const r of results) {
    const digest = digests.get(r.project_id) ?? {
      projectId: r.project_id,
      projectName: r.project_name,
      workspaceId: r.workspace_id,
      items: [],
    };
    digest.items.push({ author: r.author_name, body: r.body, pagePath: r.page_path, number: r.number, isReply: r.parent_id !== null });
    digests.set(r.project_id, digest);
  }

  // Approved and taken back between two emails cancels out, so only the outcome is told.
  const { results: approvals } = await env.DB.prepare(
    `SELECT p.id AS project_id, p.name AS project_name, p.workspace_id, a.name, a.withdrawn_at, v.name AS round
       FROM version_approvals a
       JOIN versions v ON v.id = a.version_id
       JOIN projects p ON p.id = v.project_id
      CROSS JOIN LATERAL (SELECT GREATEST(?1, COALESCE(p.notified_at, '')) AS since) w
      WHERE p.archived_at IS NULL
        AND ((a.withdrawn_at IS NULL AND a.approved_at > w.since AND a.approved_at <= ?2)
          OR (a.withdrawn_at > w.since AND a.withdrawn_at <= ?2 AND a.approved_at <= w.since))
      ORDER BY a.approved_at`,
  )
    .bind(floor, until)
    .all<{ project_id: string; project_name: string; workspace_id: string; name: string; withdrawn_at: string | null; round: string }>();
  for (const a of approvals) {
    const digest = digests.get(a.project_id) ?? {
      projectId: a.project_id,
      projectName: a.project_name,
      workspaceId: a.workspace_id,
      items: [],
    };
    digest.approvals = [...(digest.approvals ?? []), { name: a.name, round: a.round, approved: a.withdrawn_at === null }];
    digests.set(a.project_id, digest);
  }

  let sent = 0;
  let failed = 0;
  for (const digest of digests.values()) {
    const { results: members } = await env.DB.prepare(
      'SELECT u.email FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY u.email LIMIT 50',
    )
      .bind(digest.workspaceId)
      .all<{ email: string }>();
    if (members.length === 0) continue;
    try {
      await sendMail(env, { to: members.map((m) => m.email), ...digestMail(digest, env.DASHBOARD_URL.replace(/\/$/, '')) });
    } catch (err) {
      // Not marked as sent, so the next run tries again.
      console.error(`[digest] project=${digest.projectId}`, err);
      failed += 1;
      continue;
    }
    await env.DB.prepare('UPDATE projects SET notified_at = ? WHERE id = ?').bind(until, digest.projectId).run();
    sent += 1;
  }
  return { sent, failed };
}
