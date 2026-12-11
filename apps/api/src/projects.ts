import { z } from 'zod';
import type { ProjectDTO } from '@stagepin/shared/schemas';
import { ApiFailure } from './errors';
import type { Env, Project } from './env';

const HostsSchema = z.array(z.string());

type ProjectRow = {
  id: string;
  workspace_id: string;
  name: string;
  public_key: string;
  allowed_hosts: string;
  archived_at: string | null;
  widget_seen_at: string | null;
  created_at: string;
};

function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    publicKey: row.public_key,
    allowedHosts: HostsSchema.parse(JSON.parse(row.allowed_hosts)),
  };
}

export async function findProjectByKey(env: Env, publicKey: string): Promise<Project | null> {
  const row = await env.DB.prepare('SELECT * FROM projects WHERE public_key = ? AND archived_at IS NULL')
    .bind(publicKey)
    .first<ProjectRow>();
  return row ? toProject(row) : null;
}

/** True when any active project lists the host. Used for CORS preflight, which has no body. */
export async function isHostKnown(env: Env, host: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM projects, jsonb_array_elements_text(projects.allowed_hosts::jsonb) AS host(value)
      WHERE projects.archived_at IS NULL AND host.value = ? LIMIT 1`,
  )
    .bind(host)
    .first<{ ok: number }>();
  return row !== null;
}

export function originHost(origin: string | undefined): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).hostname;
  } catch {
    return null;
  }
}

/** Loads the project and checks that the request Origin host is one of its staging hosts. */
export async function requireWidgetProject(env: Env, projectKey: string, origin: string | undefined): Promise<Project> {
  const host = originHost(origin);
  if (!host) throw new ApiFailure('host_not_allowed', 'Missing or invalid Origin');
  const project = await findProjectByKey(env, projectKey);
  // Same error for an unknown project and a foreign host, so keys cannot be probed.
  if (!project || !project.allowedHosts.includes(host)) {
    throw new ApiFailure('host_not_allowed', 'This host is not a staging host of the project');
  }
  return project;
}

/** How stale "last seen" may get: every page view starts the widget, most need no write. */
const SEEN_EVERY_MS = 5 * 60 * 1000;

/** Records that the snippet is live on a staging host. */
export async function markWidgetSeen(env: Env, projectId: string, now = Date.now()): Promise<void> {
  await env.DB.prepare('UPDATE projects SET widget_seen_at = ? WHERE id = ? AND (widget_seen_at IS NULL OR widget_seen_at < ?)')
    .bind(new Date(now).toISOString(), projectId, new Date(now - SEEN_EVERY_MS).toISOString())
    .run();
}

// ---- Dashboard ----

const DTO_SELECT = `
  SELECT projects.*, (
    SELECT COUNT(*) FROM comments
     WHERE comments.project_id = projects.id AND comments.parent_id IS NULL
       AND comments.status = 'open' AND comments.deleted_at IS NULL AND comments.archived_at IS NULL
  ) AS open_comments, (
    SELECT MAX(created_at) FROM comments WHERE comments.project_id = projects.id AND comments.deleted_at IS NULL
  ) AS last_comment_at, (
    SELECT MAX(created_at) FROM comments
     WHERE comments.project_id = projects.id AND comments.deleted_at IS NULL AND comments.author_guest_id IS NOT NULL
  ) AS last_guest_comment_at
  FROM projects`;

type DashboardRow = ProjectRow & { open_comments: number; last_comment_at: string | null; last_guest_comment_at: string | null };

function toDto(row: DashboardRow): ProjectDTO {
  return {
    id: row.id,
    name: row.name,
    publicKey: row.public_key,
    allowedHosts: HostsSchema.parse(JSON.parse(row.allowed_hosts)),
    archivedAt: row.archived_at,
    openComments: row.open_comments,
    widgetSeenAt: row.widget_seen_at,
    lastCommentAt: row.last_comment_at,
    lastGuestCommentAt: row.last_guest_comment_at,
    createdAt: row.created_at,
  };
}

export async function listWorkspaceProjects(env: Env, workspaceId: string): Promise<ProjectDTO[]> {
  const { results } = await env.DB.prepare(`${DTO_SELECT} WHERE workspace_id = ? ORDER BY archived_at IS NOT NULL, created_at DESC`)
    .bind(workspaceId)
    .all<DashboardRow>();
  return results.map(toDto);
}

/** A project of the caller's workspace, or 403. Archived projects stay readable. */
export async function requireWorkspaceProject(env: Env, workspaceId: string, projectId: string): Promise<ProjectDTO> {
  const row = await env.DB.prepare(`${DTO_SELECT} WHERE id = ? AND workspace_id = ?`)
    .bind(projectId, workspaceId)
    .first<DashboardRow>();
  if (!row) throw new ApiFailure('forbidden', 'No access to this project');
  return toDto(row);
}
