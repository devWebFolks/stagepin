import { z } from 'zod';
import type { Plan } from '@stagepin/shared/plans';
import { canManage, type ProjectRole } from '@stagepin/shared/roles';
import { sitesIncludeHost, type ProjectDTO } from '@stagepin/shared/schemas';
import { ApiFailure } from './errors';
import type { Env, Project, SessionUser } from './env';

const HostsSchema = z.array(z.string());
const OriginsSchema = z.record(z.string(), z.string());

type ProjectRow = {
  id: string;
  workspace_id: string;
  name: string;
  public_key: string;
  allowed_hosts: string;
  site_origins: string;
  archived_at: string | null;
  auto_archived: boolean;
  widget_seen_at: string | null;
  auto_screenshot: boolean;
  preview_image_url?: string | null;
  preview_shot_path?: string | null;
  hosted_host: string | null;
  created_at: string;
};

function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    publicKey: row.public_key,
    allowedHosts: HostsSchema.parse(JSON.parse(row.allowed_hosts)),
    origins: OriginsSchema.parse(JSON.parse(row.site_origins)),
    autoScreenshot: row.auto_screenshot,
  };
}

export async function findProjectByKey(env: Env, publicKey: string): Promise<Project | null> {
  const row = await env.DB.prepare('SELECT * FROM projects WHERE public_key = ? AND archived_at IS NULL')
    .bind(publicKey)
    .first<ProjectRow>();
  return row ? toProject(row) : null;
}

/** True when any active project lists the host, alone or with a path. Used for CORS preflight, which has no body. */
export async function isHostKnown(env: Env, host: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM projects, jsonb_array_elements_text(projects.allowed_hosts::jsonb) AS host(value)
      WHERE projects.archived_at IS NULL AND split_part(host.value, '/', 1) = ? LIMIT 1`,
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

/**
 * Loads the project and checks that the request Origin host is one of its staging hosts.
 * An Origin has no path, so a site with a path prefix is checked on its host here; the
 * page itself is checked at boot and when a comment is posted.
 */
export async function requireWidgetProject(env: Env, projectKey: string, origin: string | undefined): Promise<Project> {
  const host = originHost(origin);
  if (!host) throw new ApiFailure('host_not_allowed', 'Missing or invalid Origin');
  const project = await findProjectByKey(env, projectKey);
  // Same error for an unknown project and a foreign host, so keys cannot be probed.
  if (!project || !sitesIncludeHost(project.allowedHosts, host)) {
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
  SELECT projects.*,
  CASE WHEN projects.workspace_id = ? THEN 'owner' ELSE (
    SELECT pm.role FROM project_members pm WHERE pm.project_id = projects.id AND pm.user_id = ?
  ) END AS role, (
    SELECT COALESCE(u.display_name, split_part(u.email, '@', 1)) FROM workspace_members m JOIN users u ON u.id = m.user_id
     WHERE m.workspace_id = projects.workspace_id AND m.role = 'owner' LIMIT 1
  ) AS owner_name, (
    SELECT COUNT(*) FROM comments
     WHERE comments.project_id = projects.id AND comments.parent_id IS NULL
       AND comments.status = 'open'
  ) AS open_comments, (
    SELECT MAX(created_at) FROM comments WHERE comments.project_id = projects.id
  ) AS last_comment_at, (
    SELECT MAX(created_at) FROM comments
     WHERE comments.project_id = projects.id AND comments.author_guest_id IS NOT NULL
  ) AS last_guest_comment_at, (
    SELECT COUNT(DISTINCT COALESCE(m.parent_id, m.id)) FROM comments m
      LEFT JOIN comment_reads cr ON cr.comment_id = COALESCE(m.parent_id, m.id) AND cr.reader_id = ?
     WHERE m.project_id = projects.id AND m.author_user_id IS DISTINCT FROM ? AND m.created_at > GREATEST(projects.reads_since, cr.read_at)
  ) AS unread, (SELECT w.plan FROM workspaces w WHERE w.id = projects.workspace_id) AS plan, up.file_name AS upload_name, up.ready_at AS uploaded_at
  FROM projects LEFT JOIN LATERAL (
    SELECT file_name, ready_at FROM site_uploads
     WHERE site_uploads.project_id = projects.id AND ready_at IS NOT NULL ORDER BY ready_at DESC LIMIT 1
  ) up ON TRUE`;

type DashboardRow = ProjectRow & {
  role: ProjectRole;
  owner_name: string | null;
  open_comments: number;
  last_comment_at: string | null;
  last_guest_comment_at: string | null;
  unread: number;
  plan: Plan;
  upload_name: string | null;
  uploaded_at: string | null;
};

function toDto(row: DashboardRow): ProjectDTO {
  return {
    id: row.id,
    name: row.name,
    publicKey: row.public_key,
    allowedHosts: HostsSchema.parse(JSON.parse(row.allowed_hosts)),
    origins: OriginsSchema.parse(JSON.parse(row.site_origins)),
    plan: row.plan,
    hosted: row.hosted_host !== null,
    upload: row.upload_name !== null && row.uploaded_at !== null ? { fileName: row.upload_name, uploadedAt: row.uploaded_at } : null,
    archivedAt: row.archived_at,
    autoArchived: row.auto_archived,
    autoScreenshot: row.auto_screenshot,
    openComments: row.open_comments,
    unread: row.unread,
    widgetSeenAt: row.widget_seen_at,
    lastCommentAt: row.last_comment_at,
    lastGuestCommentAt: row.last_guest_comment_at,
    previewImageUrl: row.preview_image_url ?? null,
    // The name of the file: another picture has another address, as browsers keep them for good.
    previewShot: row.preview_shot_path?.split('/').pop()?.split('.')[0] ?? null,
    createdAt: row.created_at,
    role: row.role,
    ownerName: row.owner_name ?? '',
  };
}

/**
 * Where the caller can see a project: projects of their own workspace (as owner) plus the
 * projects they were invited into (as member). The workspace id is bound first, then the user id.
 */
export const ACCESS = `(projects.workspace_id = ? OR projects.id IN (SELECT project_id FROM project_members WHERE user_id = ?))`;

export async function listWorkspaceProjects(env: Env, user: SessionUser): Promise<ProjectDTO[]> {
  const { results } = await env.DB.prepare(
    `${DTO_SELECT} WHERE ${ACCESS} ORDER BY archived_at IS NOT NULL, created_at DESC`,
  )
    .bind(user.workspaceId, user.userId, user.userId, user.userId, user.workspaceId, user.userId)
    .all<DashboardRow>();
  return results.map(toDto);
}

/** A project the caller can open (own workspace or invited), or 403. Archived projects stay readable. */
export async function requireProjectAccess(env: Env, user: SessionUser, projectId: string): Promise<ProjectDTO> {
  const row = await env.DB.prepare(`${DTO_SELECT} WHERE projects.id = ? AND ${ACCESS}`)
    .bind(user.workspaceId, user.userId, user.userId, user.userId, projectId, user.workspaceId, user.userId)
    .first<DashboardRow>();
  if (!row) throw new ApiFailure('forbidden', 'You have no access to this site');
  return toDto(row);
}

/** Like requireProjectAccess, but for the setup and the people: the owner and those with full access. */
export async function requireManagedProject(env: Env, user: SessionUser, projectId: string): Promise<ProjectDTO> {
  const project = await requireProjectAccess(env, user, projectId);
  if (!canManage(project.role)) throw new ApiFailure('forbidden', 'You need full access to this site to do this');
  return project;
}

/** Whose site it is. What it takes up counts for them, whoever changes it. */
export async function siteOwner(env: Env, projectId: string): Promise<{ workspaceId: string; plan: Plan }> {
  const row = await env.DB.prepare(
    'SELECT p.workspace_id, w.plan FROM projects p JOIN workspaces w ON w.id = p.workspace_id WHERE p.id = ?',
  )
    .bind(projectId)
    .first<{ workspace_id: string; plan: Plan }>();
  if (!row) throw new Error('Site without an owner');
  return { workspaceId: row.workspace_id, plan: row.plan };
}

/** Like requireProjectAccess, but only the owner (the project's workspace) passes: archiving and deleting. */
export async function requireOwnerProject(env: Env, user: SessionUser, projectId: string): Promise<ProjectDTO> {
  const project = await requireProjectAccess(env, user, projectId);
  if (project.role !== 'owner') throw new ApiFailure('forbidden', "Only the site's owner can do this");
  return project;
}

/** True when the user may use the project in the widget: workspace member or invited to the project. */
export async function canUseProject(env: Env, project: Project, userId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok WHERE EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ?)
        OR EXISTS (SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?)`,
  )
    .bind(project.workspaceId, userId, project.id, userId)
    .first<{ ok: number }>();
  return row !== null;
}

/** True when the email belongs to someone who may use the project as a member. */
export async function isTeamEmail(env: Env, project: Project, email: string): Promise<boolean> {
  const user = await env.DB.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(email).first<{ id: string }>();
  return user !== null && canUseProject(env, project, user.id);
}
