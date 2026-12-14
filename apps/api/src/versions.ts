import { nextRoundName, type VersionDTO } from '@stagepin/shared/schemas';
import { listApprovals } from './approvals';
import type { Env, WidgetPrincipal } from './env';
import { ApiFailure } from './errors';

export type VersionRow = { id: string; number: number; name: string };

const OPEN_ROOTS = `SELECT id FROM comments WHERE project_id = ?2 AND parent_id IS NULL AND status = 'open'`;

/**
 * The project's current version: the one with the highest number. A project made before
 * versions existed, or made without one, gets "Round 1" on first use.
 */
export async function currentVersion(env: Env, projectId: string): Promise<VersionRow> {
  const find = () =>
    env.DB.prepare('SELECT id, number, name FROM versions WHERE project_id = ? ORDER BY number DESC LIMIT 1')
      .bind(projectId)
      .first<VersionRow>();
  const found = await find();
  if (found) return found;
  await env.DB.prepare(
    "INSERT INTO versions (id, project_id, number, name) VALUES (?, ?, 1, 'Round 1') ON CONFLICT (project_id, number) DO NOTHING",
  )
    .bind(crypto.randomUUID(), projectId)
    .run();
  const created = await find();
  if (!created) throw new Error('Version 1 missing');
  return created;
}

/**
 * The version a widget caller reads. Without a number it is the current one; members may
 * open earlier versions, guests never see anything but the current one.
 */
export async function viewVersion(env: Env, projectId: string, principal: WidgetPrincipal, number?: number): Promise<VersionRow> {
  const current = await currentVersion(env, projectId);
  if (number === undefined || number === current.number) return current;
  if (principal.kind !== 'member') throw new ApiFailure('forbidden', 'Earlier rounds are visible to the team only');
  const row = await env.DB.prepare('SELECT id, number, name FROM versions WHERE project_id = ? AND number = ?')
    .bind(projectId, number)
    .first<VersionRow>();
  if (!row) throw new ApiFailure('validation', 'No such round');
  return row;
}

export async function listVersions(env: Env, projectId: string): Promise<VersionDTO[]> {
  await currentVersion(env, projectId);
  const { results } = await env.DB.prepare(
    `SELECT v.id, v.number, v.name, v.created_at AS "createdAt",
            COUNT(c.id) FILTER (WHERE c.status = 'open') AS open, COUNT(c.id) AS total
       FROM versions v
       LEFT JOIN comments c ON c.version_id = v.id AND c.parent_id IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL
      WHERE v.project_id = ?
      GROUP BY v.id
      ORDER BY v.number DESC`,
  )
    .bind(projectId)
    .all<VersionDTO>();
  const approvals = await listApprovals(env, projectId);
  return results.map((v) => ({ ...v, approvals: approvals.get(v.id) ?? [] }));
}

/**
 * Starts the next version. Unresolved threads move into it with their replies; resolved
 * ones stay behind as the record of the version they were settled in.
 */
export async function createVersion(env: Env, projectId: string, userId: string, name?: string): Promise<VersionRow> {
  const current = await currentVersion(env, projectId);
  const next: VersionRow = { id: crypto.randomUUID(), number: current.number + 1, name: name?.trim() || nextRoundName(current) };
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO versions (id, project_id, number, name, created_by) VALUES (?, ?, ?, ?, ?)').bind(
        next.id,
        projectId,
        next.number,
        next.name,
        userId,
      ),
      env.DB.prepare(
        `UPDATE comments SET version_id = ?1
          WHERE project_id = ?2 AND (id IN (${OPEN_ROOTS}) OR parent_id IN (${OPEN_ROOTS}))`,
      ).bind(next.id, projectId),
    ]);
  } catch {
    // Two people pressed the button at once: the other one made this number.
    throw new ApiFailure('validation', 'A new round was just started; reload to see it');
  }
  return next;
}

/** A thread reopened in an earlier version is unresolved again, so it joins the current one. */
export async function moveThreadToCurrent(env: Env, projectId: string, rootId: string) {
  const current = await currentVersion(env, projectId);
  return env.DB.prepare('UPDATE comments SET version_id = ?1 WHERE project_id = ?2 AND (id = ?3 OR parent_id = ?3)').bind(
    current.id,
    projectId,
    rootId,
  );
}
