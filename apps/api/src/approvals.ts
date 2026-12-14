import type { ApprovalDTO, RoundApproval } from '@stagepin/shared/schemas';
import { nowIso } from './crypto';
import type { Env } from './env';
import { ApiFailure } from './errors';

// Approving, taking it back and approving again alerts the team each time, so it is slowed down.
const REPEAT_AFTER_MS = 10_000;

const OPEN_IN_ROUND = `SELECT COUNT(*) FROM comments
  WHERE version_id = ? AND parent_id IS NULL AND status = 'open' AND deleted_at IS NULL AND archived_at IS NULL`;

type Row = { approved_at: string; withdrawn_at: string | null };

const find = (env: Env, versionId: string, guestId: string) =>
  env.DB.prepare('SELECT approved_at, withdrawn_at FROM version_approvals WHERE version_id = ? AND guest_id = ?')
    .bind(versionId, guestId)
    .first<Row>();

/** What the approval dialog shows a guest about a round. */
export async function roundApproval(env: Env, versionId: string, guestId: string): Promise<RoundApproval> {
  const [count, row] = await Promise.all([
    env.DB.prepare(`SELECT (${OPEN_IN_ROUND}) AS open`).bind(versionId).first<{ open: number }>(),
    find(env, versionId, guestId),
  ]);
  return { open: Number(count?.open ?? 0), approvedAt: row && !row.withdrawn_at ? row.approved_at : null };
}

/** Records the approval. False when this guest had already approved the round. */
export async function approveRound(env: Env, versionId: string, guestId: string, name: string, now = Date.now()): Promise<boolean> {
  const row = await find(env, versionId, guestId);
  if (row && !row.withdrawn_at) return false;
  if (row && now - Date.parse(row.approved_at) < REPEAT_AFTER_MS) {
    throw new ApiFailure('rate_limited', 'Wait a few seconds before approving again');
  }
  await env.DB.prepare(
    `INSERT INTO version_approvals (id, version_id, guest_id, name, open_comments, approved_at)
     VALUES (?, ?, ?, ?, (${OPEN_IN_ROUND}), ?)
     ON CONFLICT (version_id, guest_id) DO UPDATE
       SET name = excluded.name, open_comments = excluded.open_comments, approved_at = excluded.approved_at, withdrawn_at = NULL`,
  )
    .bind(crypto.randomUUID(), versionId, guestId, name, versionId, nowIso())
    .run();
  return true;
}

/** Takes the approval back. False when there was none. */
export async function withdrawApproval(env: Env, versionId: string, guestId: string): Promise<boolean> {
  const row = await find(env, versionId, guestId);
  if (!row || row.withdrawn_at) return false;
  await env.DB.prepare('UPDATE version_approvals SET withdrawn_at = ? WHERE version_id = ? AND guest_id = ?')
    .bind(nowIso(), versionId, guestId)
    .run();
  return true;
}

/** Standing approvals of every round of a project, by round id, earliest first. */
export async function listApprovals(env: Env, projectId: string): Promise<Map<string, ApprovalDTO[]>> {
  const { results } = await env.DB.prepare(
    `SELECT a.version_id, a.name, a.approved_at, a.open_comments
       FROM version_approvals a JOIN versions v ON v.id = a.version_id
      WHERE v.project_id = ? AND a.withdrawn_at IS NULL
      ORDER BY a.approved_at`,
  )
    .bind(projectId)
    .all<{ version_id: string; name: string; approved_at: string; open_comments: number }>();
  const byRound = new Map<string, ApprovalDTO[]>();
  for (const r of results) {
    const list = byRound.get(r.version_id) ?? [];
    list.push({ name: r.name, approvedAt: r.approved_at, openComments: r.open_comments });
    byRound.set(r.version_id, list);
  }
  return byRound;
}
