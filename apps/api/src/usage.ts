import type { UsageResponse } from '@stagepin/shared/schemas';
import { isoIn, nowIso } from './crypto';
import type { Env } from './env';

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * What the sites of a workspace use, archived ones included. What a plan
 * limits is checked in plans.ts. One statement, because each one is a trip to the database.
 */
export async function loadUsage(env: Env, workspaceId: string): Promise<UsageResponse> {
  const row = await env.DB.prepare(
    `WITH p AS (SELECT * FROM projects WHERE workspace_id = ?1),
          c AS (SELECT comments.* FROM comments JOIN p ON p.id = comments.project_id)
     SELECT
       (SELECT COUNT(*) FROM p WHERE archived_at IS NULL)::int AS "activeSites",
       (SELECT COUNT(*) FROM p WHERE archived_at IS NOT NULL)::int AS "archivedSites",
       (SELECT COUNT(*) FROM p WHERE EXISTS (SELECT 1 FROM site_uploads u WHERE u.project_id = p.id AND u.ready_at IS NOT NULL))::int AS "uploadedSites",
       -- Once each, however many of the sites they are on. UNION drops the repeats.
       (SELECT COUNT(*) FROM (
          SELECT user_id FROM workspace_members WHERE workspace_id = ?1
          UNION SELECT pm.user_id FROM project_members pm JOIN p ON p.id = pm.project_id) team)::int AS "teamMembers",
       (SELECT COUNT(DISTINCT i.email) FROM project_invites i JOIN p ON p.id = i.project_id
         WHERE i.email IS NOT NULL AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?2)::int AS "pendingInvites",
       -- Opening the link makes a guest too; only those who said who they are count.
       (SELECT COUNT(DISTINCT COALESCE(g.client_id, g.id)) FROM guests g JOIN p ON p.id = g.project_id
         WHERE g.client_id IS NOT NULL OR g.display_name IS NOT NULL)::int AS "guests",
       (SELECT COUNT(*) FROM c WHERE parent_id IS NULL)::int AS "comments",
       (SELECT COUNT(*) FROM c WHERE parent_id IS NOT NULL)::int AS "replies",
       (SELECT COUNT(*) FROM c WHERE created_at > ?3)::int AS "recentComments",
       (SELECT COUNT(DISTINCT (project_id, page_path)) FROM c)::int AS "pages",
       (SELECT COUNT(*) FROM comment_images ci JOIN c ON c.id = ci.comment_id)::int AS "attachments",
       (SELECT COUNT(*) FROM c WHERE screenshot_path IS NOT NULL)::int AS "screenshots",
       -- float8 comes back as a number, where the sum itself would be text.
       (SELECT COALESCE(SUM(u.size), 0) FROM uploads u JOIN p ON p.id = u.project_id)::float8 AS "commentBytes",
       (SELECT COALESCE(SUM(u.size), 0) FROM site_uploads u JOIN p ON p.id = u.project_id WHERE u.ready_at IS NOT NULL)::float8 AS "siteBytes",
       (SELECT COUNT(*) FROM project_notifications n JOIN p ON p.id = n.project_id WHERE n.kind = 'slack')::int AS "slackSites",
       (SELECT COUNT(*) FROM agent_grants g JOIN p ON p.id = g.project_id)::int AS "agentKeys"`,
  )
    .bind(workspaceId, nowIso(), isoIn(-MONTH_MS))
    .first<UsageResponse>();
  return row!;
}
