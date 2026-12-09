import { Hono } from 'hono';
import {
  BootRequestSchema,
  CreateCommentSchema,
  GuestMeRequestSchema,
  GuestSessionRequestSchema,
  ListCommentsQuerySchema,
  ProjectKeySchema,
  type BootResponse,
  type CreateCommentResponse,
  type GuestMeResponse,
  type GuestSessionResponse,
  type ListCommentsResponse,
  type ListPagesResponse,
} from '@stagepin/shared/schemas';
import { z } from 'zod';
import { authenticateWidget, authorName, issueGuestToken } from '../auth';
import { insertRoot, listPageComments, listPages, recentWrites } from '../comments';
import { sha256Hex } from '../crypto';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { parse, readJson, setCors, type Ctx } from '../http';
import { requireWidgetProject } from '../projects';

export const COMMENT_WRITES_PER_MINUTE = 30;

/** Loads the project, verifies the Origin host, and opens CORS for that origin only. */
async function widgetProject(c: Ctx, projectKey: string) {
  const origin = c.req.header('Origin');
  const project = await requireWidgetProject(c.env, projectKey, origin);
  if (origin) setCors(c, origin);
  return project;
}

export const widgetRoutes = new Hono<AppEnv>();

widgetRoutes.post('/widget/boot', async (c) => {
  const { projectKey } = parse(BootRequestSchema, await readJson(c));
  const project = await widgetProject(c, projectKey);
  return c.json<BootResponse>({ enabled: true, projectName: project.name });
});

widgetRoutes.post('/guest/session', async (c) => {
  const input = parse(GuestSessionRequestSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const link = await c.env.DB.prepare('SELECT id, revoked_at FROM review_links WHERE token_hash = ? AND project_id = ?')
    .bind(await sha256Hex(input.reviewToken), project.id)
    .first<{ id: string; revoked_at: string | null }>();
  if (!link) throw new ApiFailure('unauthorized', 'Unknown review link');
  if (link.revoked_at) throw new ApiFailure('link_revoked', 'This review link was revoked');

  const guestId = crypto.randomUUID();
  await c.env.DB.prepare('INSERT INTO guests (id, project_id, review_link_id) VALUES (?, ?, ?)')
    .bind(guestId, project.id, link.id)
    .run();
  const token = await issueGuestToken(c.env, guestId, project.id, link.id);
  return c.json<GuestSessionResponse>({ token, guestId }, 201);
});

widgetRoutes.patch('/guest/me', async (c) => {
  const body = await readJson(c);
  const { projectKey } = parse(z.object({ projectKey: ProjectKeySchema }), body);
  const input = parse(GuestMeRequestSchema, body);
  const project = await widgetProject(c, projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  if (principal.kind !== 'guest') throw new ApiFailure('forbidden', 'Only guests have a guest profile');
  await c.env.DB.prepare('UPDATE guests SET display_name = ?, email = ? WHERE id = ?')
    .bind(input.displayName, input.email ?? null, principal.guestId)
    .run();
  return c.json<GuestMeResponse>({ guestId: principal.guestId, displayName: input.displayName, email: input.email ?? null });
});

widgetRoutes.get('/comments', async (c) => {
  const query = parse(ListCommentsQuerySchema, {
    projectKey: c.req.query('projectKey'),
    path: c.req.query('path'),
  });
  const project = await widgetProject(c, query.projectKey);
  await authenticateWidget(c.env, c.req.header('Authorization'), project);
  if (query.path === undefined) {
    return c.json<ListPagesResponse>({ pages: await listPages(c.env, project.id) });
  }
  return c.json<ListCommentsResponse>({ comments: await listPageComments(c.env, project.id, query.path) });
});

widgetRoutes.post('/comments', async (c) => {
  const input = parse(CreateCommentSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const author = principal.kind === 'member' ? { userId: principal.userId } : { guestId: principal.guestId };

  if ((await recentWrites(c.env, author)) >= COMMENT_WRITES_PER_MINUTE) {
    throw new ApiFailure('rate_limited', 'Too many comments, try again in a minute');
  }
  const pageUrl = new URL(input.pageUrl);
  if (!project.allowedHosts.includes(pageUrl.hostname)) {
    throw new ApiFailure('host_not_allowed', 'pageUrl is not on a staging host of the project');
  }
  if (input.parentId !== undefined || input.anchor === undefined) {
    // Replies arrive with the review loop (M2).
    throw new ApiFailure('validation', 'Replies are not supported yet');
  }

  const comment = await insertRoot(c.env, {
    projectId: project.id,
    pageUrl: pageUrl.toString(),
    pagePath: pageUrl.pathname,
    author,
    authorName: await authorName(c.env, principal),
    body: input.body,
    anchor: input.anchor,
  });
  return c.json<CreateCommentResponse>({ comment }, 201);
});
