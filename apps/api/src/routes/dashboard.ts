import { Hono } from 'hono';
import { findPreviewImage } from '../preview-image';
import {
  ConnectOAuthSchema,
  ConnectSlackSchema,
  CreateProjectSchema,
  CreateReviewLinkSchema,
  DeleteProjectCommentsSchema,
  ImageLinksRequestSchema,
  InstallCheckRequestSchema,
  PlanTokenSchema,
  RequestPlanSchema,
  StartUploadSchema,
  UpdateProjectCommentsSchema,
  MemberTokenRequestSchema,
  MarkReadSchema,
  UpdateProjectCommentSchema,
  UpdateProjectSchema,
  UpdateReviewLinkSchema,
  type CreateReviewLinkResponse,
  type InstallCheckResponse,
  type MemberTokenResponse,
  type ProjectCommentsResponse,
  type ProjectNotificationsResponse,
  type ProjectResponse,
  type PlanRequestDTO,
  type PlanResponse,
  type ProjectThreadResponse,
  type ProjectsResponse,
  type ReviewLinkDTO,
  type ReviewLinksResponse,
  type AuthorizeResponse,
  type StartUploadResponse,
  type UsageResponse,
  sitesIncludeHost,
  siteOrigins,
  sitesMatchUrl,
} from '@stagepin/shared/schemas';
import { memberSession, requireSession, requireSiteSession } from '../auth';
import { listProjectCommentRows, loadThread, updateRootComments } from '../comments';
import { markRead } from '../reads';
import { deleteArchivedProject, deleteComments } from '../deletion';
import { finishUpload, mayUpload, newHostedOrigin, requireUploads, startUpload } from '../site-uploads';
import { sendSlackTest } from '../slack';
import { exchangeSlackCode, slackAppEnabled, slackAuthorizeUrl, slackStateMatches } from '../slack-oauth';
import { imageLinks, imagePart, imagePosition, sendImage, type ImageRef } from '../uploads';
import { isPending, loadVideoAccount, mayBePending, refreshInBackground, removeVideoAccount, requireRecordingPlan, saveVideoAccount } from '../recordings';
import { exchangeVimeoCode, tryAccount, vimeoAuthorizeUrl, vimeoEnabled, VimeoRefusal, vimeoStateMatches } from '../vimeo';
import { decryptText, encryptText, nowIso, randomProjectKey, randomToken, sha256Hex } from '../crypto';
import type { AppEnv, Env, SessionUser } from '../env';
import { ApiFailure } from '../errors';
import { parse, readJson, type Ctx } from '../http';
import { withLinks } from '../links';
import { loadNotifications, removeNotification, saveSlackWebhook, slackWebhookFor } from '../notifications';
import { lockStatement } from '../limits';
import { approvePlan, findPlanRequest, loadPlan, NO_SITE_ROOM, planOf, requestPlan, siteRoom, sitesLock } from '../plans';
import { loadUsage } from '../usage';
import { ACCESS, canUseProject, findProjectByKey, listWorkspaceProjects, markWidgetSeen, requireManagedProject, requireOwnerProject, requireProjectAccess, siteOwner } from '../projects';

export const dashboardRoutes = new Hono<AppEnv>();

const session = (c: Ctx) => requireSession(c.env, c.req.header('Authorization'));
const param = (c: Ctx, name: string) => c.req.param(name) ?? '';
/** For routes that only need to know the caller is on the site's team. */
const siteSession = (c: Ctx) => requireSiteSession(c.env, c.req.header('Authorization'), param(c, 'id'));

/** The addresses as they were typed, with the http:// or port that the schema drops. Call it on a body the schema has passed. */
const typedHosts = (body: unknown) => (body as { allowedHosts?: string[] }).allowedHosts ?? [];

/** A project as the dashboard shows it, with its link. */
const projectFor = async (c: Ctx, user: SessionUser, id: string) =>
  (await withLinks(c.env, [await requireProjectAccess(c.env, user, id)], user.userId))[0]!;

dashboardRoutes.get('/projects', async (c) => {
  const user = await session(c);
  const [plan, projects] = await Promise.all([planOf(c.env, user.workspaceId), listWorkspaceProjects(c.env, user)]);
  return c.json<ProjectsResponse>({ projects: await withLinks(c.env, projects, user.userId), hosting: mayUpload(c.env, plan), plan });
});

// For the Plan page: what the caller's own sites use, not the ones shared with them.
dashboardRoutes.get('/usage', async (c) => {
  const user = await session(c);
  return c.json<UsageResponse>(await loadUsage(c.env, user.workspaceId));
});

dashboardRoutes.get('/plan', async (c) => {
  const user = await session(c);
  return c.json<PlanResponse>({ plan: await loadPlan(c.env, user.workspaceId) });
});

dashboardRoutes.post('/plan/request', async (c) => {
  const user = await session(c);
  const { note } = parse(RequestPlanSchema, await readJson(c));
  await requestPlan(c.env, user, note ?? '');
  return c.json<PlanResponse>({ plan: await loadPlan(c.env, user.workspaceId) });
});

// Behind the link in the email, for whoever holds it: no sign-in, so that it works on a phone too.
dashboardRoutes.post('/plan/find', async (c) => {
  const { token } = parse(PlanTokenSchema, await readJson(c));
  return c.json<PlanRequestDTO>(await findPlanRequest(c.env, token));
});
dashboardRoutes.post('/plan/approve', async (c) => {
  const { token } = parse(PlanTokenSchema, await readJson(c));
  return c.json<PlanRequestDTO>(await approvePlan(c.env, token));
});

dashboardRoutes.post('/projects', async (c) => {
  const user = await session(c);
  const body = await readJson(c);
  const input = parse(CreateProjectSchema, body);
  const id = crypto.randomUUID();
  if (input.hosted) requireUploads(c.env, await planOf(c.env, user.workspaceId));
  const hosted = input.hosted ? newHostedOrigin(c.env.SITES_URL!, input.name) : null;
  const hosts = hosted ? [hosted.hostname] : [...new Set(input.allowedHosts)];
  const origins = siteOrigins(hosted ? [hosted.origin] : typedHosts(body));
  const [, saved] = await c.env.DB.batch([
    lockStatement(c.env, sitesLock(user.workspaceId)),
    c.env.DB.prepare(
      `INSERT INTO projects (id, workspace_id, name, public_key, allowed_hosts, site_origins, hosted_host)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE ${siteRoom('?2')} RETURNING id`,
    ).bind(id, user.workspaceId, input.name, randomProjectKey(), JSON.stringify(hosts), JSON.stringify(origins), hosted?.hostname ?? null),
  ]);
  if (!saved?.results.length) throw new ApiFailure('validation', NO_SITE_ROOM);
  return c.json<ProjectResponse>({ project: await projectFor(c, user, id) }, 201);
});

dashboardRoutes.get('/projects/:id', async (c) => {
  const user = await session(c);
  return c.json<ProjectResponse>({ project: await projectFor(c, user, param(c, 'id')) });
});

dashboardRoutes.patch('/projects/:id', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  const body = await readJson(c);
  const input = parse(UpdateProjectSchema, body);
  // An archived site is deleted in time, so that is not for others to start or to stop.
  if (input.archived !== undefined && project.role !== 'owner') throw new ApiFailure('forbidden', "Only the site's owner can archive or restore it");
  if (project.hosted && input.allowedHosts) throw new ApiFailure('validation', 'The address of an uploaded site stays as it is');
  const name = input.name ?? project.name;
  const hosts = input.allowedHosts ? [...new Set(input.allowedHosts)] : project.allowedHosts;
  const origins = input.allowedHosts ? siteOrigins(typedHosts(body), project.origins) : project.origins;
  const archivedAt = input.archived === undefined ? project.archivedAt : input.archived ? (project.archivedAt ?? nowIso()) : null;
  // Back from the archive, a site has the whole time without use ahead of it again.
  const restoredAt = project.archivedAt && !archivedAt ? nowIso() : null;
  // Only the owner gets here with a site from the archive, so the plan is the caller's.
  const [, saved] = await c.env.DB.batch([
    lockStatement(c.env, sitesLock(user.workspaceId)),
    c.env.DB.prepare(
      `UPDATE projects SET name = ?, allowed_hosts = ?, site_origins = ?, archived_at = ?, auto_screenshot = ?,
          auto_archived = ?, restored_at = COALESCE(?, restored_at)
        WHERE id = ? ${restoredAt ? `AND ${siteRoom('projects.workspace_id')}` : ''} RETURNING id`,
    ).bind(name, JSON.stringify(hosts), JSON.stringify(origins ?? {}), archivedAt, input.autoScreenshot ?? project.autoScreenshot ?? true, archivedAt !== null && project.autoArchived === true, restoredAt, project.id),
  ]);
  if (!saved?.results.length) throw new ApiFailure('validation', NO_SITE_ROOM);
  return c.json<ProjectResponse>({ project: await projectFor(c, user, project.id) });
});

// Only from the archive, so that a site in use takes two steps to lose.
dashboardRoutes.delete('/projects/:id', async (c) => {
  const user = await session(c);
  const project = await requireOwnerProject(c.env, user, param(c, 'id'));
  if (!project.archivedAt || !(await deleteArchivedProject(c.env, project.id, project.archivedAt))) {
    throw new ApiFailure('validation', 'Archive the site before you delete it');
  }
  return c.body(null, 204);
});

// A site that comes as an archive: the browser asks for a link, sends the file straight to the storage and says when it is there.
dashboardRoutes.post('/projects/:id/uploads', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  const owner = await siteOwner(c.env, project.id);
  requireUploads(c.env, owner.plan);
  const input = parse(StartUploadSchema, await readJson(c));
  return c.json<StartUploadResponse>(await startUpload(c.env, project, owner.workspaceId, user.userId, input), 201);
});

dashboardRoutes.post('/projects/:id/uploads/:uploadId/finish', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  await finishUpload(c.env, project.id, param(c, 'uploadId'));
  return c.json<ProjectResponse>({ project: await projectFor(c, user, project.id) });
});

// Install check: fetch the staging page and look for the embed snippet with this project key.
dashboardRoutes.post('/projects/:id/install-check', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const { url } = parse(InstallCheckRequestSchema, await readJson(c));
  const target = new URL(url);
  if (!sitesMatchUrl(project.allowedHosts, target)) {
    throw new ApiFailure('host_not_allowed', 'Add this address to the staging addresses first');
  }
  let html: string;
  try {
    const res = await fetch(target.toString(), { redirect: 'follow', headers: { Accept: 'text/html' } });
    if (!res.ok) return c.json<InstallCheckResponse>({ installed: false, reason: `The page answered with error ${res.status}, so we could not look inside.` });
    html = (await res.text()).slice(0, 2_000_000);
  } catch {
    return c.json<InstallCheckResponse>({ installed: false, reason: 'The page did not open. Check the address.' });
  }
  const hasKey = new RegExp(`data-project=["']${project.publicKey}["']`).test(html);
  const picture = findPreviewImage(html, target);
  if (picture) await c.env.DB.prepare('UPDATE projects SET preview_image_url = ? WHERE id = ?').bind(picture, project.id).run();
  if (hasKey) await markWidgetSeen(c.env, project.id);
  return c.json<InstallCheckResponse>(
    hasKey ? { installed: true } : { installed: false, reason: 'It is not on that page. Publish the site after you paste it, then check again.' },
  );
});

async function listLinks(env: Env, projectId: string): Promise<ReviewLinkDTO[]> {
  const [links, guests] = await env.DB.batch<Record<string, string | null>>([
    env.DB.prepare('SELECT id, label, created_at, revoked_at, url_enc FROM review_links WHERE project_id = ? ORDER BY created_at DESC').bind(projectId),
    env.DB.prepare(
      `SELECT g.id, g.review_link_id, COALESCE(cl.display_name, g.display_name) AS display_name, g.created_at,
              g.client_id, cl.email,
              (SELECT COUNT(*) FROM comments c WHERE c.author_guest_id = g.id) AS comments
         FROM guests g LEFT JOIN clients cl ON cl.id = g.client_id
        WHERE g.project_id = ? ORDER BY g.created_at`,
    ).bind(projectId),
  ]);
  const rows = links?.results ?? [];
  // Revoked links no longer work, so their URL is not shown.
  const urls = await Promise.all(rows.map((l) => (l.revoked_at ? null : decryptText(l.url_enc, env.JWT_SECRET))));
  return rows.map((l, i) => ({
    id: l.id ?? '',
    label: l.label ?? '',
    createdAt: l.created_at ?? '',
    revokedAt: l.revoked_at ?? null,
    url: urls[i] ?? null,
    guests: (guests?.results ?? [])
      .filter((g) => g.review_link_id === l.id)
      .map((g) => ({
        id: g.id ?? '',
        displayName: g.display_name ?? null,
        clientId: g.client_id ?? null,
        email: g.email ?? null,
        createdAt: g.created_at ?? '',
        comments: Number(g.comments ?? 0),
      })),
  }));
}

dashboardRoutes.get('/projects/:id/review-links', async (c) => {
  await siteSession(c);
  const projectId = param(c, 'id');
  return c.json<ReviewLinksResponse>({ links: await listLinks(c.env, projectId) });
});

dashboardRoutes.post('/projects/:id/review-links', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const input = parse(CreateReviewLinkSchema, await readJson(c));
  const target = new URL(input.targetUrl);
  if (!sitesMatchUrl(project.allowedHosts, target)) {
    throw new ApiFailure('host_not_allowed', 'The target page must be on a staging host');
  }
  const token = randomToken();
  const id = crypto.randomUUID();
  target.searchParams.set('review', token);
  await c.env.DB.prepare(
    'INSERT INTO review_links (id, project_id, token_hash, label, created_by, url_enc) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(id, project.id, await sha256Hex(token), input.label, user.userId, await encryptText(target.toString(), c.env.JWT_SECRET))
    .run();
  const link = (await listLinks(c.env, project.id)).find((l) => l.id === id);
  if (!link) throw new Error('Created link missing');
  return c.json<CreateReviewLinkResponse>({ link, token, url: target.toString() }, 201);
});

dashboardRoutes.patch('/projects/:id/review-links/:linkId', async (c) => {
  await siteSession(c);
  const projectId = param(c, 'id');
  parse(UpdateReviewLinkSchema, await readJson(c));
  const res = await c.env.DB.prepare(
    'UPDATE review_links SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND project_id = ?',
  )
    .bind(nowIso(), param(c, 'linkId'), projectId)
    .run();
  if (!res.meta.changes) throw new ApiFailure('forbidden', 'No such review link in this project');
  return c.json<ReviewLinksResponse>({ links: await listLinks(c.env, projectId) });
});

// A new link in place of the old one, which stops working for every guest who has it. The team
// is let in by who they are, so an old link still brings them to the site.
dashboardRoutes.post('/projects/:id/link/replace', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  await c.env.DB.prepare('UPDATE review_links SET revoked_at = ? WHERE project_id = ? AND revoked_at IS NULL')
    .bind(nowIso(), project.id)
    .run();
  // Showing the project makes its new link.
  return c.json<ProjectResponse>({ project: await projectFor(c, user, project.id) });
});

// Called by the dashboard's widget sign-in popup.
dashboardRoutes.post('/widget/member-token', async (c) => {
  const user = await session(c);
  const input = parse(MemberTokenRequestSchema, await readJson(c));
  const project = await findProjectByKey(c.env, input.projectKey);
  if (!project || !(await canUseProject(c.env, project, user.userId))) throw new ApiFailure('forbidden', 'You have no access to this site');
  // An origin has no path: a site listed with a path is matched on its host.
  if (!sitesIncludeHost(project.allowedHosts, new URL(input.origin).hostname)) {
    throw new ApiFailure('host_not_allowed', 'That site is not a staging host of the project');
  }
  return c.json<MemberTokenResponse>(await memberSession(c.env, user.userId, project.id, user.sessionId));
});

dashboardRoutes.get('/projects/:id/comments', async (c) => {
  const user = await siteSession(c);
  const projectId = param(c, 'id');
  const comments = await listProjectCommentRows(c.env, projectId, user.userId);
  if (comments.some(mayBePending)) refreshInBackground(c.env, projectId);
  return c.json<ProjectCommentsResponse>({ comments });
});

// The same change on several comments at once, for "Resolve 5" in the inbox.
dashboardRoutes.patch('/projects/:id/comments', async (c) => {
  const user = await siteSession(c);
  const projectId = param(c, 'id');
  const { ids, ...input } = parse(UpdateProjectCommentsSchema, await readJson(c));
  // A comment deleted in the widget meanwhile is skipped; the list in the reply shows it gone.
  await updateRootComments(c.env, projectId, ids, user.userId, input);
  return c.json<ProjectCommentsResponse>({ comments: await listProjectCommentRows(c.env, projectId, user.userId) });
});

// Deletes root comments of this project for good, with their replies. Ids already gone are skipped.
dashboardRoutes.post('/projects/:id/comments/delete', async (c) => {
  const user = await siteSession(c);
  const projectId = param(c, 'id');
  const { ids } = parse(DeleteProjectCommentsSchema, await readJson(c));
  const { results } = await c.env.DB.prepare(
    `SELECT id FROM comments WHERE project_id = ? AND parent_id IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
  )
    .bind(projectId, ...ids)
    .all<{ id: string }>();
  await deleteComments(c.env, results.map((r) => r.id));
  return c.json<ProjectCommentsResponse>({ comments: await listProjectCommentRows(c.env, projectId, user.userId) });
});

// The caller has opened a thread, or marks everything on the site as read.
dashboardRoutes.post('/projects/:id/comments/read', async (c) => {
  const user = await siteSession(c);
  await markRead(c.env, param(c, 'id'), { userId: user.userId }, parse(MarkReadSchema, await readJson(c)));
  return c.json({ ok: true });
});

dashboardRoutes.patch('/projects/:id/comments/:commentId', async (c) => {
  const user = await siteSession(c);
  const projectId = param(c, 'id');
  const input = parse(UpdateProjectCommentSchema, await readJson(c));
  const id = param(c, 'commentId');
  await updateRootComments(c.env, projectId, [id], user.userId, input);
  const comments = await listProjectCommentRows(c.env, projectId, user.userId);
  if (!comments.some((row) => row.id === id)) throw new ApiFailure('validation', 'Comment not found');
  return c.json<ProjectCommentsResponse>({ comments });
});

// One thread with its replies, for the comment sheet in the dashboard.
dashboardRoutes.get('/projects/:id/comments/:commentId', async (c) => {
  const user = await siteSession(c);
  const projectId = param(c, 'id');
  const comment = await loadThread(c.env, projectId, param(c, 'commentId'), { userId: user.userId });
  if (!comment) throw new ApiFailure('validation', 'Comment not found');
  if (isPending(comment.video)) refreshInBackground(c.env, projectId);
  return c.json<ProjectThreadResponse>({ comment });
});

/** `/projects/<id>/preview`, or `/projects/<id>/comments/<id>/` and the picture's own part. */
function imageRef(path: string): ImageRef | null {
  const [, project, comment, part] = /^\/projects\/([\w-]+)\/(?:preview(?:\/[\w-]+)?|comments\/([\w-]+)\/(.+))$/.exec(path) ?? [];
  if (!project) return null;
  if (!comment) return { path, project, comment: null, position: null };
  const position = imagePart(part ?? '');
  return position === undefined ? null : { path, project, comment, position };
}

// Links for the pictures on screen, from any of the caller's sites. The paths are those of the
// routes below, which stay for when a link does not work.
dashboardRoutes.post('/projects/image-links', async (c) => {
  const user = await session(c);
  const { paths } = parse(ImageLinksRequestSchema, await readJson(c));
  const refs = paths.flatMap((path) => imageRef(path) ?? []);
  return c.json(await imageLinks(c.env, refs, ACCESS, [user.workspaceId, user.userId]));
});

// The screenshot the widget took for the site card. The name at the end only keeps a browser from
// showing the one it kept from before.
dashboardRoutes.get('/projects/:id/preview/:shot?', async (c) => {
  await siteSession(c);
  const projectId = param(c, 'id');
  const row = await c.env.DB.prepare('SELECT preview_shot_path FROM projects WHERE id = ?')
    .bind(projectId)
    .first<{ preview_shot_path: string | null }>();
  return sendImage(c, row?.preview_shot_path);
});

dashboardRoutes.get('/projects/:id/comments/:commentId/screenshot', async (c) => {
  await siteSession(c);
  const projectId = param(c, 'id');
  const row = await c.env.DB.prepare(
    'SELECT screenshot_path FROM comments WHERE id = ? AND project_id = ? AND parent_id IS NULL',
  )
    .bind(param(c, 'commentId'), projectId)
    .first<{ screenshot_path: string | null }>();
  return sendImage(c, row?.screenshot_path);
});

dashboardRoutes.get('/projects/:id/comments/:commentId/:kind{images|files}/:position', async (c) => {
  await siteSession(c);
  const projectId = param(c, 'id');
  const row = await c.env.DB.prepare(
    `SELECT i.object_key FROM comment_images i JOIN comments c ON c.id = i.comment_id
      WHERE c.id = ? AND c.project_id = ? AND i.position = ?`,
  )
    .bind(param(c, 'commentId'), projectId, imagePosition(c))
    .first<{ object_key: string }>();
  return sendImage(c, row?.object_key);
});

// Notifications: where a project sends alerts about new comments (Slack for now).
dashboardRoutes.get('/projects/:id/notifications', async (c) => {
  await siteSession(c);
  const projectId = param(c, 'id');
  return c.json<ProjectNotificationsResponse>(await loadNotifications(c.env, projectId));
});

// Connecting sends a test message first, so a wrong or revoked webhook is never saved.
dashboardRoutes.post('/projects/:id/notifications/slack', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  const { webhookUrl } = parse(ConnectSlackSchema, await readJson(c));
  try {
    await sendSlackTest(c.env, webhookUrl, project.name);
  } catch (error) {
    console.error('[slack] test on connect failed', error);
    throw new ApiFailure('validation', 'Slack did not accept a test message. Check the webhook URL and try again.');
  }
  await saveSlackWebhook(c.env, project.id, webhookUrl, user.userId);
  return c.json<ProjectNotificationsResponse>(await loadNotifications(c.env, project.id));
});

// One-click connect, step 1: the dashboard asks where to send the browser. Slack then shows
// its own screen, where people pick the workspace and the channel.
dashboardRoutes.post('/projects/:id/notifications/slack/authorize', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  if (!slackAppEnabled(c.env)) throw new ApiFailure('validation', 'Connecting Slack is not set up yet');
  return c.json<AuthorizeResponse>({ url: await slackAuthorizeUrl(c.env, project.id, user.userId) });
});

// Step 2: Slack sent the browser back to the dashboard with a one-time code. The state must
// come from the same person and site, so nobody can connect somebody else's channel to theirs.
dashboardRoutes.post('/projects/:id/notifications/slack/oauth', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  if (!slackAppEnabled(c.env)) throw new ApiFailure('validation', 'Connecting Slack is not set up yet');
  const { code, state } = parse(ConnectOAuthSchema, await readJson(c));
  if (!(await slackStateMatches(c.env, state, project.id, user.userId))) {
    throw new ApiFailure('validation', 'This Slack connection expired. Try again.');
  }
  let hook;
  try {
    hook = await exchangeSlackCode(c.env, code);
    await sendSlackTest(c.env, hook.webhookUrl, project.name);
  } catch (error) {
    console.error('[slack] one-click connect failed', error);
    throw new ApiFailure('validation', 'Slack did not finish connecting. Try again.');
  }
  await saveSlackWebhook(c.env, project.id, hook.webhookUrl, user.userId, hook.place);
  return c.json<ProjectNotificationsResponse>(await loadNotifications(c.env, project.id));
});

dashboardRoutes.post('/projects/:id/notifications/slack/test', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const webhookUrl = await slackWebhookFor(c.env, project.id);
  if (!webhookUrl) throw new ApiFailure('validation', 'Slack is not connected');
  try {
    await sendSlackTest(c.env, webhookUrl, project.name);
  } catch (error) {
    console.error('[slack] test failed', error);
    throw new ApiFailure('validation', 'Slack did not accept the test message. The webhook may have been removed in Slack.');
  }
  return c.body(null, 204);
});

dashboardRoutes.delete('/projects/:id/notifications/slack', async (c) => {
  const user = await session(c);
  const project = await requireManagedProject(c.env, user, param(c, 'id'));
  await removeNotification(c.env, project.id, 'slack');
  return c.json<ProjectNotificationsResponse>(await loadNotifications(c.env, project.id));
});

// The Vimeo account recordings go to. It belongs to the owner and serves all their sites, so only they change it.
dashboardRoutes.post('/projects/:id/notifications/vimeo/authorize', async (c) => {
  const user = await session(c);
  const project = await requireOwnerProject(c.env, user, param(c, 'id'));
  if (!vimeoEnabled(c.env)) throw new ApiFailure('validation', 'Connecting Vimeo is not set up yet');
  await requireRecordingPlan(c.env, user.workspaceId);
  return c.json<AuthorizeResponse>({ url: await vimeoAuthorizeUrl(c.env, { projectId: project.id, userId: user.userId }) });
});

dashboardRoutes.post('/projects/:id/notifications/vimeo/oauth', async (c) => {
  const user = await session(c);
  const project = await requireOwnerProject(c.env, user, param(c, 'id'));
  if (!vimeoEnabled(c.env)) throw new ApiFailure('validation', 'Connecting Vimeo is not set up yet');
  await requireRecordingPlan(c.env, user.workspaceId);
  const { code, state } = parse(ConnectOAuthSchema, await readJson(c));
  if (!(await vimeoStateMatches(c.env, state, { projectId: project.id, userId: user.userId }))) {
    throw new ApiFailure('validation', 'This Vimeo connection expired. Try again.');
  }
  try {
    const account = await exchangeVimeoCode(c.env, code);
    // An account that cannot take a private video is found out here, not by a client after five minutes of talking.
    await tryAccount(c.env, account.token);
    await saveVideoAccount(c.env, user.workspaceId, user.userId, account);
  } catch (error) {
    console.error('[vimeo] connect failed', error);
    throw new ApiFailure('validation', error instanceof VimeoRefusal ? error.message : 'Vimeo did not finish connecting. Try again.');
  }
  return c.json<ProjectNotificationsResponse>(await loadNotifications(c.env, project.id));
});

dashboardRoutes.delete('/projects/:id/notifications/vimeo', async (c) => {
  const user = await session(c);
  const project = await requireOwnerProject(c.env, user, param(c, 'id'));
  await removeVideoAccount(c.env, user.workspaceId);
  return c.json<ProjectNotificationsResponse>(await loadNotifications(c.env, project.id));
});
