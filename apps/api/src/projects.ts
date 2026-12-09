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

// ---- Dashboard ----

const DTO_SELECT = `
  SELECT projects.*, (
    SELECT COUNT(*) FROM comments
     WHERE comments.project_id = projects.id AND comments.parent_id IS NULL
       AND comments.status = 'open' AND comments.deleted_at IS NULL AND comments.archived_at IS NULL
  ) AS open_comments
  FROM projects`;

function toDto(row: ProjectRow & { open_comments: number }): ProjectDTO {
  return {
    id: row.id,
    name: row.name,
    publicKey: row.public_key,
    allowedHosts: HostsSchema.parse(JSON.parse(row.allowed_hosts)),
    archivedAt: row.archived_at,
    openComments: row.open_comments,
    createdAt: row.created_at,
  };
}

export async function listWorkspaceProjects(env: Env, workspaceId: string): Promise<ProjectDTO[]> {
  const { results } = await env.DB.prepare(`${DTO_SELECT} WHERE workspace_id = ? ORDER BY archived_at IS NOT NULL, created_at DESC`)
    .bind(workspaceId)
    .all<ProjectRow & { open_comments: number }>();
  return results.map(toDto);
}

/** A project of the caller's workspace, or 403. Archived projects stay readable. */
export async function requireWorkspaceProject(env: Env, workspaceId: string, projectId: string): Promise<ProjectDTO> {
  const row = await env.DB.prepare(`${DTO_SELECT} WHERE id = ? AND workspace_id = ?`)
    .bind(projectId, workspaceId)
    .first<ProjectRow & { open_comments: number }>();
  if (!row) throw new ApiFailure('forbidden', 'No access to this project');
  return toDto(row);
}
