import { z } from 'zod';
import { ApiFailure } from './errors';
import type { Env, Project } from './env';

const HostsSchema = z.array(z.string());

type ProjectRow = {
  id: string;
  workspace_id: string;
  name: string;
  public_key: string;
  allowed_hosts: string;
};

export async function findProjectByKey(env: Env, publicKey: string): Promise<Project | null> {
  const row = await env.DB.prepare(
    `SELECT id, workspace_id, name, public_key, allowed_hosts
       FROM projects WHERE public_key = ? AND archived_at IS NULL`,
  )
    .bind(publicKey)
    .first<ProjectRow>();
  if (!row) return null;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    publicKey: row.public_key,
    allowedHosts: HostsSchema.parse(JSON.parse(row.allowed_hosts)),
  };
}

/** True when any active project lists the host. Used for CORS preflight, which has no body. */
export async function isHostKnown(env: Env, host: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM projects, json_each(projects.allowed_hosts)
      WHERE projects.archived_at IS NULL AND json_each.value = ? LIMIT 1`,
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
