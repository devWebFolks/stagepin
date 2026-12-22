import { Hono } from 'hono';
import {
  BootRequestSchema,
  CreateInviteSchema,
  CreateCommentSchema,
  SCREENSHOT_MAX_BYTES,
  UpdateCommentSchema,
  type CreateReplyResponse,
  type UpdateCommentResponse,
  type UploadResponse,
  GuestMeRequestSchema,
  GuestSessionRequestSchema,
  ListCommentsQuerySchema,
  ProjectKeySchema,
  type BootResponse,
  type CreateCommentResponse,
  type CreateInviteResponse,
  type GuestMeResponse,
  type GuestSessionResponse,
  type ListCommentsResponse,
  type ListPagesResponse,
  type PeopleResponse,
  type ProjectTeamResponse,
  COMMENT_LINKS_LABEL,
  PROJECT_LINK_LABEL,
  type ShareTokenResponse,
  type ViewersResponse,
  sitesMatchUrl,
} from '@stagepin/shared/schemas';
import { z } from 'zod';
import { authenticateWidget, authorIdentity, issueGuestToken } from '../auth';
import { saveClientProfile } from '../clients';
import {
  authorOf,
  findComment,
  insertReply,
  insertRoot,
  isMine,
  listAllComments,
  listPageComments,
  listPages,
  loadThread,
  recentWrites,
  reopenStatement,
  replyDto,
  reviewStatement,
} from '../comments';
import { decryptText, encryptText, nowIso, randomToken, sha256Hex } from '../crypto';
import { deleteComments } from '../deletion';
import { imagePosition, recentUploads, requireOwnUpload, sendImage, storeUpload, UPLOADS_PER_MINUTE } from '../uploads';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { parse, readJson, setCors, type Ctx } from '../http';
import { markWidgetSeen, requireWidgetProject } from '../projects';
import { listPeople, mentionedPeople, notifyMentioned, personDto } from '../people';
import { notifySlack } from '../slack';
import { createInvite, loadTeam } from '../team';
import { listViewers, markViewing } from '../viewers';

/** A comment the caller may act on. */
async function commentFor(c: Ctx, projectId: string, id: string) {
  const row = await findComment(c.env, projectId, id);
  if (!row) throw new ApiFailure('validation', 'Comment not found');
  return row;
}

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
  const { projectKey, pageUrl } = parse(BootRequestSchema, await readJson(c));
  const project = await widgetProject(c, projectKey);
  // A site listed with a path (user.github.io/site) keeps the widget off the host's other paths.
  // Older widget builds send no pageUrl and get the host-level check only.
  if (pageUrl !== undefined && !sitesMatchUrl(project.allowedHosts, pageUrl)) {
    return c.json<BootResponse>({ enabled: false });
  }
  // The dashboard shows this as "Installed"; the widget must start even if the write fails.
  await markWidgetSeen(c.env, project.id).catch((err) => console.error('[boot] last seen', err));
  const needsPreview = await siteNeedsPreview(c, project.id).catch(() => false);
  return c.json<BootResponse>({ enabled: true, projectName: project.name, autoScreenshot: project.autoScreenshot, needsPreview });
});

/** No og:image, no screenshot of its own and no comment with one: the site card has nothing to show. */
async function siteNeedsPreview(c: Ctx, projectId: string): Promise<boolean> {
  const row = await c.env.DB.prepare(
    `SELECT 1 AS yes FROM projects
      WHERE id = ? AND preview_image_url IS NULL AND preview_shot_path IS NULL
        AND NOT EXISTS (SELECT 1 FROM comments WHERE comments.project_id = projects.id AND comments.screenshot_path IS NOT NULL)`,
  )
    .bind(projectId)
    .first<{ yes: number }>();
  return !!row;
}

/**
 * The screenshot the widget took for the site card, after uploading it. Only the first one
 * counts, and only from someone signed in: a member or a guest with a review link.
 */
widgetRoutes.post('/site-preview', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const author = authorOf(await authenticateWidget(c.env, c.req.header('Authorization'), project));
  const { screenshotPath } = parse(z.object({ screenshotPath: z.string().min(1).max(300) }), await readJson(c));
  await requireOwnUpload(c.env, project.id, author, screenshotPath);
  await c.env.DB.prepare('UPDATE projects SET preview_shot_path = ? WHERE id = ? AND preview_shot_path IS NULL')
    .bind(screenshotPath, project.id)
    .run();
  return c.json({ ok: true });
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
  const me = await saveClientProfile(c.env, project, principal.guestId, input.displayName, input.email);
  return c.json<GuestMeResponse>({ guestId: principal.guestId, ...me });
});

/**
 * The review token for "Copy link" and Share, so the person who opens the link gets the
 * widget. A guest shares the link they came through, which gives nobody more access than
 * the guest already has. A member shares the project's one link, the same as in the
 * dashboard; it is made here when the project has none yet.
 */
widgetRoutes.post('/share-token', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const tokenOf = async (urlEnc: string | null | undefined) => {
    const url = await decryptText(urlEnc, c.env.JWT_SECRET);
    return url ? new URL(url).searchParams.get('review') : null;
  };

  if (principal.kind === 'guest') {
    const link = await c.env.DB.prepare('SELECT url_enc FROM review_links WHERE id = ? AND project_id = ? AND revoked_at IS NULL')
      .bind(principal.reviewLinkId, project.id)
      .first<{ url_enc: string | null }>();
    return c.json<ShareTokenResponse>({ reviewToken: await tokenOf(link?.url_enc) });
  }

  const existing = await c.env.DB.prepare(
    `SELECT url_enc FROM review_links
      WHERE project_id = ? AND revoked_at IS NULL AND url_enc IS NOT NULL
      ORDER BY label = ?, created_at LIMIT 1`,
  )
    .bind(project.id, COMMENT_LINKS_LABEL)
    .first<{ url_enc: string }>();
  const known = await tokenOf(existing?.url_enc);
  if (known) return c.json<ShareTokenResponse>({ reviewToken: known });

  const token = randomToken();
  const target = new URL(`https://${project.allowedHosts[0]}/`);
  target.searchParams.set('review', token);
  await c.env.DB.prepare('INSERT INTO review_links (id, project_id, token_hash, label, created_by, url_enc) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), project.id, await sha256Hex(token), PROJECT_LINK_LABEL, principal.userId, await encryptText(target.toString(), c.env.JWT_SECRET))
    .run();
  return c.json<ShareTokenResponse>({ reviewToken: token }, 201);
});

const projectKeyQuery = (c: Ctx) => parse(ProjectKeySchema, c.req.query('projectKey'));

// The widget reports in while its tab is visible and gets back who else is there.
widgetRoutes.post('/viewers', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  await markViewing(c.env, principal);
  return c.json<ViewersResponse>({ viewers: await listViewers(c.env, principal) });
});

// Who can be pinged with @ in a comment.
widgetRoutes.get('/people', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const viewer = authorOf(principal);
  return c.json<PeopleResponse>({ people: (await listPeople(c.env, project)).map((p) => personDto(p, viewer)) });
});

/** The team's emails and invites are for members only: a client must not see them. */
async function teamMember(c: Ctx) {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  if (principal.kind !== 'member') throw new ApiFailure('forbidden', 'Only the team can do this');
  return { project, userId: principal.userId };
}

/** For the staging site: invites by email only, and no links, which would let anyone holding them in. */
const withoutLinks = ({ members, invites }: ProjectTeamResponse): ProjectTeamResponse => ({
  members,
  invites: invites.filter((i) => i.email).map((i) => ({ ...i, url: null })),
});

widgetRoutes.get('/team', async (c) => {
  const { project, userId } = await teamMember(c);
  return c.json<ProjectTeamResponse>(withoutLinks(await loadTeam(c.env, userId, project.id)));
});

widgetRoutes.post('/team/invites', async (c) => {
  const { project, userId } = await teamMember(c);
  const { email } = parse(CreateInviteSchema.required(), await readJson(c));
  const { invite, team, emailed } = await createInvite(c.env, project, userId, email);
  // The link comes back only when there is no other way to pass it on.
  return c.json<CreateInviteResponse>({ invite: emailed ? { ...invite, url: null } : invite, team: withoutLinks(team), emailed }, 201);
});

widgetRoutes.get('/comments', async (c) => {
  const query = parse(ListCommentsQuerySchema, {
    projectKey: c.req.query('projectKey'),
    path: c.req.query('path'),
  });
  const project = await widgetProject(c, query.projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const viewer = authorOf(principal);
  if (query.path === undefined) {
    const [pages, comments] = await Promise.all([
      listPages(c.env, project.id),
      listAllComments(c.env, project.id, viewer),
    ]);
    return c.json<ListPagesResponse>({ pages, comments });
  }
  return c.json<ListCommentsResponse>({ comments: await listPageComments(c.env, project.id, query.path, viewer) });
});

widgetRoutes.post('/comments', async (c) => {
  const input = parse(CreateCommentSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const author = authorOf(principal);

  if ((await recentWrites(c.env, author)) >= COMMENT_WRITES_PER_MINUTE) {
    throw new ApiFailure('rate_limited', 'Too many comments, try again in a minute');
  }
  const imagePaths = input.imagePaths ?? [];
  for (const path of input.screenshotPath ? [...imagePaths, input.screenshotPath] : imagePaths) {
    await requireOwnUpload(c.env, project.id, author, path);
  }
  const { name, email: authorEmail } = await authorIdentity(c.env, principal);
  const mentions = await mentionedPeople(c.env, project, input.body, input.mentions ?? []);
  const ping = (number: number, pageUrl: string) =>
    notifyMentioned(c.env, { project, people: mentions, author, authorName: name, body: input.body, number, pageUrl });

  if (input.parentId !== undefined) {
    const root = await commentFor(c, project.id, input.parentId);
    if (root.parent_id !== null) throw new ApiFailure('validation', 'Replies must point to a root comment');
    const reply = await insertReply(c.env, {
      root,
      author,
      authorName: name,
      body: input.body,
      context: input.context,
      screenshotPath: input.screenshotPath ?? null,
      imagePaths,
      mentions,
    });
    ping(root.number ?? 0, root.page_url);
    notifySlack(c.env, {
      projectId: project.id,
      projectName: project.name,
      number: root.number ?? 0,
      isReply: true,
      isGuest: principal.kind === 'guest',
      author: name,
      authorEmail,
      body: input.body,
      pageUrl: root.page_url,
      pagePath: root.page_path,
    });
    return c.json<CreateReplyResponse>({ reply }, 201);
  }

  const pageUrl = new URL(input.pageUrl);
  if (!sitesMatchUrl(project.allowedHosts, pageUrl)) {
    throw new ApiFailure('host_not_allowed', 'pageUrl is not on a staging host of the project');
  }
  pageUrl.hash = '';
  const comment = await insertRoot(c.env, {
    projectId: project.id,
    pageUrl: pageUrl.toString(),
    pagePath: pageUrl.pathname,
    author,
    authorName: name,
    body: input.body,
    anchor: input.anchor,
    context: input.context,
    screenshotPath: input.screenshotPath ?? null,
    imagePaths,
    mentions,
  });
  ping(comment.number, pageUrl.toString());
  notifySlack(c.env, {
    projectId: project.id,
    projectName: project.name,
    number: comment.number,
    isReply: false,
    isGuest: principal.kind === 'guest',
    author: name,
    authorEmail,
    body: input.body,
    pageUrl: pageUrl.toString(),
    pagePath: pageUrl.pathname,
  });
  return c.json<CreateCommentResponse>({ comment }, 201);
});

// Author edits the body or attaches a screenshot once; members and clients change status, members put a thread in review (root comments only).
widgetRoutes.patch('/comments/:id', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const viewer = authorOf(principal);
  const input = parse(UpdateCommentSchema, await readJson(c));
  const row = await commentFor(c, project.id, c.req.param('id'));

  if (input.body !== undefined && !isMine(row, viewer)) {
    throw new ApiFailure('forbidden', 'Only the author can edit a comment');
  }
  if (input.status !== undefined) {
    if (row.parent_id !== null) throw new ApiFailure('validation', 'Replies have no status');
  }
  if (input.inReview !== undefined) {
    if (principal.kind !== 'member') throw new ApiFailure('forbidden', 'Only the team can mark a comment as in review');
    if (row.parent_id !== null) throw new ApiFailure('validation', 'Replies have no status');
  }

  if (input.screenshotPath !== undefined) {
    if (!isMine(row, viewer)) throw new ApiFailure('forbidden', 'Only the author can attach a screenshot');
    if (row.screenshot_path !== null) throw new ApiFailure('validation', 'The comment already has a screenshot');
    await requireOwnUpload(c.env, project.id, viewer, input.screenshotPath);
  }

  const statements = [];
  if (input.screenshotPath !== undefined) {
    statements.push(
      c.env.DB.prepare('UPDATE comments SET screenshot_path = ? WHERE id = ? AND screenshot_path IS NULL').bind(
        input.screenshotPath,
        row.id,
      ),
    );
  }
  if (input.body !== undefined) {
    statements.push(c.env.DB.prepare('UPDATE comments SET body = ? WHERE id = ?').bind(input.body, row.id));
  }
  if (input.status === 'resolved' && row.status !== 'resolved') {
    statements.push(
      c.env.DB.prepare("UPDATE comments SET status = 'resolved', resolved_by = ?, resolved_by_guest = ?, resolved_at = ? WHERE id = ?").bind(
        'userId' in viewer ? viewer.userId : null,
        'guestId' in viewer ? viewer.guestId : null,
        nowIso(),
        row.id,
      ),
    );
  } else if (input.status === 'open' && row.status !== 'open') {
    statements.push(reopenStatement(c.env, row.id, input.inReview === true));
  }
  if (input.inReview !== undefined && principal.kind === 'member') {
    statements.push(reviewStatement(c.env, row.id, principal.userId, input.inReview));
  }
  if (statements.length > 0) await c.env.DB.batch(statements);

  if (row.parent_id !== null) {
    const updated = await findComment(c.env, project.id, row.id);
    if (!updated) throw new Error('Reply vanished');
    return c.json<UpdateCommentResponse>({ reply: replyDto(updated, viewer) });
  }
  const thread = await loadThread(c.env, project.id, row.id, viewer);
  if (!thread) throw new Error('Thread vanished');
  return c.json<UpdateCommentResponse>({ comment: thread });
});

// The author or any member deletes a comment, for good and with its replies.
widgetRoutes.delete('/comments/:id', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const row = await commentFor(c, project.id, c.req.param('id'));
  if (principal.kind !== 'member' && !isMine(row, authorOf(principal))) {
    throw new ApiFailure('forbidden', 'Only the author or a member can delete a comment');
  }
  await deleteComments(c.env, [row.id]);
  return c.json({ ok: true });
});

widgetRoutes.post('/uploads', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const author = authorOf(await authenticateWidget(c.env, c.req.header('Authorization'), project));
  if ((await recentUploads(c.env, author)) >= UPLOADS_PER_MINUTE) {
    throw new ApiFailure('rate_limited', 'Too many uploads, try again in a minute');
  }
  const declared = Number(c.req.header('Content-Length') ?? '0');
  if (declared > SCREENSHOT_MAX_BYTES) throw new ApiFailure('validation', 'Images must be 5 MB or smaller');
  const screenshotPath = await storeUpload(c.env, project.id, author, await c.req.arrayBuffer());
  return c.json<UploadResponse>({ screenshotPath }, 201);
});

// Streams the image after the auth check. The bucket itself is private.
widgetRoutes.get('/comments/:id/screenshot', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const row = await commentFor(c, project.id, c.req.param('id'));
  return sendImage(c, row.screenshot_path);
});

widgetRoutes.get('/comments/:id/images/:position', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const row = await commentFor(c, project.id, c.req.param('id'));
  const image = await c.env.DB.prepare('SELECT object_key FROM comment_images WHERE comment_id = ? AND position = ?')
    .bind(row.id, imagePosition(c))
    .first<{ object_key: string }>();
  return sendImage(c, image?.object_key);
});
