import { screenshotStore } from '../storage';
import { Hono } from 'hono';
import {
  ApproveRoundSchema,
  BootRequestSchema,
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
  type GuestMeResponse,
  type GuestSessionResponse,
  type ListCommentsResponse,
  type ListPagesResponse,
  SHARE_LINK_LABEL,
  type RoundApproval,
  type ShareTokenResponse,
  type WidgetVersionsResponse,
} from '@stagepin/shared/schemas';
import { z } from 'zod';
import { authenticateWidget, authorName, issueGuestToken } from '../auth';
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
  replyDto,
} from '../comments';
import { decryptText, encryptText, nowIso, randomToken, sha256Hex } from '../crypto';
import { recentUploads, requireOwnUpload, storeUpload, UPLOADS_PER_MINUTE } from '../uploads';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { parse, readJson, setCors, type Ctx } from '../http';
import { markWidgetSeen, requireWidgetProject } from '../projects';
import { notifySlack, notifySlackApproval } from '../slack';
import { approveRound, roundApproval, withdrawApproval } from '../approvals';
import { currentVersion, moveThreadToCurrent, viewVersion } from '../versions';
import type { WidgetPrincipal } from '../env';

const READ_ONLY = 'This comment belongs to an earlier round, which is read only';

/** A comment the caller may act on: guests only reach the current version. */
async function commentFor(c: Ctx, projectId: string, principal: WidgetPrincipal, id: string) {
  const current = await currentVersion(c.env, projectId);
  const row = await findComment(c.env, projectId, id, principal.kind === 'guest' ? current.id : undefined);
  if (!row) throw new ApiFailure('validation', 'Comment not found');
  return { row, current, inCurrent: row.version_id === current.id };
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
  const { projectKey } = parse(BootRequestSchema, await readJson(c));
  const project = await widgetProject(c, projectKey);
  // The dashboard shows this as "Installed"; the widget must start even if the write fails.
  await markWidgetSeen(c.env, project.id).catch((err) => console.error('[boot] last seen', err));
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

/**
 * The review token for "Copy link" on a comment, so the person who opens the link gets
 * the widget and lands on the comment. A guest shares the link they came through, which
 * gives nobody more access than the guest already has. A member shares the project's
 * "Comment links" review link, created on first use; revoking it in the dashboard turns
 * every copied comment link off without touching the links sent to clients.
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
      WHERE project_id = ? AND label = ? AND revoked_at IS NULL AND url_enc IS NOT NULL
      ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(project.id, SHARE_LINK_LABEL)
    .first<{ url_enc: string }>();
  const known = await tokenOf(existing?.url_enc);
  if (known) return c.json<ShareTokenResponse>({ reviewToken: known });

  const token = randomToken();
  const target = new URL(`https://${project.allowedHosts[0]}/`);
  target.searchParams.set('review', token);
  await c.env.DB.prepare('INSERT INTO review_links (id, project_id, token_hash, label, created_by, url_enc) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), project.id, await sha256Hex(token), SHARE_LINK_LABEL, principal.userId, await encryptText(target.toString(), c.env.JWT_SECRET))
    .run();
  return c.json<ShareTokenResponse>({ reviewToken: token }, 201);
});

const projectKeyQuery = (c: Ctx) => parse(ProjectKeySchema, c.req.query('projectKey'));

// The team sees every version, newest first; guests only the current one.
widgetRoutes.get('/versions', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const current = await currentVersion(c.env, project.id);
  if (principal.kind !== 'member') {
    return c.json<WidgetVersionsResponse>({
      versions: [{ number: current.number, name: current.name }],
      current: current.number,
      approval: await roundApproval(c.env, current.id, principal.guestId),
    });
  }
  const { results } = await c.env.DB.prepare('SELECT number, name FROM versions WHERE project_id = ? ORDER BY number DESC')
    .bind(project.id)
    .all<{ number: number; name: string }>();
  return c.json<WidgetVersionsResponse>({ versions: results, current: current.number });
});

/** The guest, the project and the round an approval is about. Only clients approve, and only the current round. */
async function approvalRequest(c: Ctx) {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  if (principal.kind !== 'guest') throw new ApiFailure('forbidden', 'Only clients approve a round');
  const { round } = parse(ApproveRoundSchema, await readJson(c));
  const current = await currentVersion(c.env, project.id);
  if (round !== current.number) throw new ApiFailure('validation', 'A new round has started. Reload the page to see it.');
  return { project, guestId: principal.guestId, name: await authorName(c.env, principal), current };
}

// "Approve round": the client signs the current round off, and can take it back.
widgetRoutes.post('/approval', async (c) => {
  const { project, guestId, name, current } = await approvalRequest(c);
  const changed = await approveRound(c.env, current.id, guestId, name);
  const approval = await roundApproval(c.env, current.id, guestId);
  if (changed) {
    notifySlackApproval(c.env, {
      projectId: project.id,
      projectName: project.name,
      author: name,
      round: current,
      approved: true,
      openComments: approval.open,
    });
  }
  return c.json<RoundApproval>(approval);
});

widgetRoutes.post('/approval/withdraw', async (c) => {
  const { project, guestId, name, current } = await approvalRequest(c);
  const changed = await withdrawApproval(c.env, current.id, guestId);
  const approval = await roundApproval(c.env, current.id, guestId);
  if (changed) {
    notifySlackApproval(c.env, {
      projectId: project.id,
      projectName: project.name,
      author: name,
      round: current,
      approved: false,
      openComments: approval.open,
    });
  }
  return c.json<RoundApproval>(approval);
});

widgetRoutes.get('/comments', async (c) => {
  const query = parse(ListCommentsQuerySchema, {
    projectKey: c.req.query('projectKey'),
    path: c.req.query('path'),
    version: c.req.query('version'),
  });
  const project = await widgetProject(c, query.projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const viewer = authorOf(principal);
  const version = await viewVersion(c.env, project.id, principal, query.version);
  if (query.path === undefined) {
    const [pages, comments] = await Promise.all([
      listPages(c.env, project.id, version.id),
      listAllComments(c.env, project.id, viewer, version.id),
    ]);
    return c.json<ListPagesResponse>({ pages, comments });
  }
  return c.json<ListCommentsResponse>({ comments: await listPageComments(c.env, project.id, query.path, viewer, version.id) });
});

widgetRoutes.post('/comments', async (c) => {
  const input = parse(CreateCommentSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const author = authorOf(principal);

  if ((await recentWrites(c.env, author)) >= COMMENT_WRITES_PER_MINUTE) {
    throw new ApiFailure('rate_limited', 'Too many comments, try again in a minute');
  }
  if (input.screenshotPath) await requireOwnUpload(c.env, project.id, author, input.screenshotPath);
  const name = await authorName(c.env, principal);

  if (input.parentId !== undefined) {
    const { row: root, inCurrent } = await commentFor(c, project.id, principal, input.parentId);
    if (root.parent_id !== null) throw new ApiFailure('validation', 'Replies must point to a root comment');
    if (!inCurrent) throw new ApiFailure('validation', READ_ONLY);
    const reply = await insertReply(c.env, {
      root,
      author,
      authorName: name,
      body: input.body,
      context: input.context,
      screenshotPath: input.screenshotPath ?? null,
    });
    notifySlack(c.env, {
      projectId: project.id,
      projectName: project.name,
      number: root.number ?? 0,
      isReply: true,
      isGuest: principal.kind === 'guest',
      author: name,
      body: input.body,
      pageUrl: root.page_url,
      pagePath: root.page_path,
    });
    return c.json<CreateReplyResponse>({ reply }, 201);
  }

  const pageUrl = new URL(input.pageUrl);
  if (!project.allowedHosts.includes(pageUrl.hostname)) {
    throw new ApiFailure('host_not_allowed', 'pageUrl is not on a staging host of the project');
  }
  pageUrl.hash = '';
  const current = await currentVersion(c.env, project.id);
  const comment = await insertRoot(c.env, {
    versionId: current.id,
    projectId: project.id,
    pageUrl: pageUrl.toString(),
    pagePath: pageUrl.pathname,
    author,
    authorName: name,
    body: input.body,
    anchor: input.anchor,
    context: input.context,
    screenshotPath: input.screenshotPath ?? null,
  });
  notifySlack(c.env, {
    projectId: project.id,
    projectName: project.name,
    number: comment.number,
    isReply: false,
    isGuest: principal.kind === 'guest',
    author: name,
    body: input.body,
    pageUrl: pageUrl.toString(),
    pagePath: pageUrl.pathname,
  });
  return c.json<CreateCommentResponse>({ comment }, 201);
});

// Author edits the body or attaches a screenshot once; members change status (root comments only).
widgetRoutes.patch('/comments/:id', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const viewer = authorOf(principal);
  const input = parse(UpdateCommentSchema, await readJson(c));
  const { row, inCurrent } = await commentFor(c, project.id, principal, c.req.param('id'));
  // An earlier version is a record: the only change is reopening, which brings the thread back.
  const reopening = input.status === 'open' && input.body === undefined && input.screenshotPath === undefined;
  if (!inCurrent && !reopening) throw new ApiFailure('validation', READ_ONLY);

  if (input.body !== undefined && !isMine(row, viewer)) {
    throw new ApiFailure('forbidden', 'Only the author can edit a comment');
  }
  if (input.status !== undefined) {
    if (principal.kind !== 'member') throw new ApiFailure('forbidden', 'Only members can resolve or reopen');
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
      c.env.DB.prepare("UPDATE comments SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE id = ?").bind(
        'userId' in viewer ? viewer.userId : null,
        nowIso(),
        row.id,
      ),
    );
  } else if (input.status === 'open' && row.status !== 'open') {
    statements.push(
      c.env.DB.prepare("UPDATE comments SET status = 'open', resolved_by = NULL, resolved_at = NULL WHERE id = ?").bind(row.id),
    );
    if (!inCurrent) statements.push(await moveThreadToCurrent(c.env, project.id, row.id));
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

// Soft delete by the author or any member.
widgetRoutes.delete('/comments/:id', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const { row, inCurrent } = await commentFor(c, project.id, principal, c.req.param('id'));
  if (!inCurrent) throw new ApiFailure('validation', READ_ONLY);
  if (principal.kind !== 'member' && !isMine(row, authorOf(principal))) {
    throw new ApiFailure('forbidden', 'Only the author or a member can delete a comment');
  }
  await c.env.DB.prepare('UPDATE comments SET deleted_at = ? WHERE id = ?').bind(nowIso(), row.id).run();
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
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const { row } = await commentFor(c, project.id, principal, c.req.param('id'));
  if (!row.screenshot_path) throw new ApiFailure('validation', 'No screenshot');
  const object = await screenshotStore(c.env).get(row.screenshot_path);
  if (!object) throw new ApiFailure('validation', 'No screenshot');
  return c.body(object.body, 200, {
    'Content-Type': object.contentType,
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
});
