import { BRAND } from '@stagepin/shared/brand';
import { Hono } from 'hono';
import { ATTACHMENTS_MAX_BYTES } from '@stagepin/shared/attachments';
import {
  BootRequestSchema,
  CreateCommentSchema,
  StartRecordingSchema,
  ImageLinksRequestSchema,
  UpdateCommentSchema,
  type CreateReplyResponse,
  type UpdateCommentResponse,
  type UploadResponse,
  type StartRecordingResponse,
  GuestMeRequestSchema,
  GuestSessionRequestSchema,
  ListCommentsQuerySchema,
  MarkReadSchema,
  ProjectKeySchema,
  type BootResponse,
  type CommentDTO,
  type CreateCommentResponse,
  type GuestMeResponse,
  type GuestSessionResponse,
  type ListCommentsResponse,
  type ListPagesResponse,
  type MemberTokenResponse,
  type PeopleResponse,
  type ProjectTeamResponse,
  type ShareTokenResponse,
  type ViewersResponse,
  SiteCodeRequestSchema,
  siteAddress,
  sitesMatchUrl,
  splitSite,
} from '@stagepin/shared/schemas';
import { SITE_PICTURE_MIN_WIDTH } from '@stagepin/shared/context';
import { pagePathOf } from '@stagepin/shared/page';
import { z } from 'zod';
import { authenticateWidget, authorIdentity, issueGuestToken, memberSession } from '../auth';
import { needsEmailCode, saveClientProfile } from '../clients';
import { clientSubject, issueCode, takeCode } from '../email-codes';
import { sendGuestCode } from '../mail';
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
  recentGuestWrites,
  recentWrites,
  reopenStatement,
  replyDto,
  reviewStatement,
  type NewFile,
} from '../comments';
import { attachRecording, canRecord, discardRecording, hearVoice, isPending, refreshInBackground, requireOwnRecording, startRecording, VOICE_MAX_BYTES } from '../recordings';
import { nowIso, sha256Hex } from '../crypto';
import { deleteComments } from '../deletion';
import { imageLinks, imagePart, imagePosition, limitUploads, requireOwnUpload, sendImage, storeUpload, TOO_LARGE } from '../uploads';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { clientIp, parse, readJson, setCors, type Ctx } from '../http';
import { projectLinkToken, takeSiteCode, tokenOfLink } from '../links';
import { canUseProject, isTeamEmail, markWidgetSeen, originHost, requireWidgetProject } from '../projects';
import { planOf } from '../plans';
import { listPeople, mentionedPeople, notifyMentioned, personDto } from '../people';
import { fetchPreviewImage } from '../preview-image';
import { countUnreadElsewhere, markRead } from '../reads';
import { notifySlack } from '../slack';
import { loadTeam } from '../team';
import { listViewers, markViewing } from '../viewers';

/** A comment the caller may act on. */
async function commentFor(c: Ctx, projectId: string, id: string) {
  const row = await findComment(c.env, projectId, id);
  if (!row) throw new ApiFailure('validation', 'Comment not found');
  return row;
}

export const COMMENT_WRITES_PER_MINUTE = 30;
/** All guests of one site together. */
export const GUEST_WRITES_PER_MINUTE = 120;
/** New guest sessions in an hour: from one address (an office shares one), and by one link. */
export const GUEST_SESSIONS_PER_IP = 40;
export const GUEST_SESSIONS_PER_LINK = 400;

/** Loads the project, verifies the Origin host, and opens CORS for that origin only. */
async function widgetProject(c: Ctx, projectKey: string) {
  const origin = c.req.header('Origin');
  const project = await requireWidgetProject(c.env, projectKey, origin);
  if (origin) setCors(c, origin);
  return project;
}

export const widgetRoutes = new Hono<AppEnv>();

widgetRoutes.post('/widget/boot', async (c) => {
  const { projectKey, pageUrl, extension } = parse(BootRequestSchema, await readJson(c));
  const project = await widgetProject(c, projectKey);
  // A site listed with a path (user.github.io/site) keeps the widget off the host's other paths.
  // Older widget builds send no pageUrl and get the host-level check only.
  if (pageUrl !== undefined && !sitesMatchUrl(project.allowedHosts, pageUrl)) {
    return c.json<BootResponse>({ enabled: false });
  }
  // The extension is part of Unlimited. The code on the site works on every plan.
  if (extension && (await planOf(c.env, project.workspaceId)) === 'free') return c.json<BootResponse>({ enabled: false });
  // The dashboard shows this as "Installed"; the widget must start even if the write fails.
  const [needsPreview, recording] = await Promise.all([
    siteNeedsPreview(c, project.id).catch(() => false),
    canRecord(c.env, project.workspaceId).catch(() => false),
    markWidgetSeen(c.env, project.id).catch((err) => console.error('[boot] last seen', err)),
  ]);
  if (needsPreview) {
    const looking = findSharingPicture(c, project).catch((err) => console.error('[boot] og:image', err));
    c.env.waitUntil?.(looking);
  }
  return c.json<BootResponse>({
    enabled: true,
    projectName: project.name,
    autoScreenshot: project.autoScreenshot,
    needsPreview: needsPreview && isHomePage(project.allowedHosts, pageUrl),
    recording,
  });
});

/** The page a site opens on: the site card shows its hero, not some page further in. */
function isHomePage(sites: string[], pageUrl: string | undefined): boolean {
  if (pageUrl === undefined) return false;
  const { hostname, pathname } = new URL(pageUrl);
  return sites.map(splitSite).some(({ host, path }) => host === hostname && pagePathOf(pathname) === (path || '/'));
}

/** No og:image and no screenshot of its own: the site card has nothing to show. */
async function siteNeedsPreview(c: Ctx, projectId: string): Promise<boolean> {
  const row = await c.env.DB.prepare(
    'SELECT 1 AS yes FROM projects WHERE id = ? AND preview_image_url IS NULL AND preview_shot_path IS NULL',
  )
    .bind(projectId)
    .first<{ yes: number }>();
  return !!row;
}

/** Keeps the og:image of the site's home page for its card, whatever page the widget started on. */
async function findSharingPicture(c: Ctx, project: Awaited<ReturnType<typeof widgetProject>>): Promise<void> {
  const host = originHost(c.req.header('Origin'));
  const site = project.allowedHosts.find((s) => splitSite(s).host === host);
  const picture = site ? await fetchPreviewImage(siteAddress(site, project.origins)) : null;
  if (!picture) return;
  await c.env.DB.prepare('UPDATE projects SET preview_image_url = ? WHERE id = ? AND preview_image_url IS NULL').bind(picture, project.id).run();
}

/**
 * The screenshot the widget took for the site card, after uploading it, for a site without an
 * og:image. Only the first one from a wide window counts, and only from someone signed in: a
 * member or a guest with a review link.
 */
widgetRoutes.post('/site-preview', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const author = authorOf(await authenticateWidget(c.env, c.req.header('Authorization'), project));
  const { screenshotPath, width } = parse(
    z.object({ screenshotPath: z.string().min(1).max(300), width: z.number().optional() }),
    await readJson(c),
  );
  await requireOwnUpload(c.env, project.id, author, screenshotPath);
  // Widgets from before the width was sent took it on phones too.
  if (width === undefined || width < SITE_PICTURE_MIN_WIDTH) return c.json({ ok: true });
  await c.env.DB.prepare('UPDATE projects SET preview_shot_path = ? WHERE id = ? AND preview_shot_path IS NULL')
    .bind(screenshotPath, project.id)
    .run();
  return c.json({ ok: true });
});

// A member who came through the site's link while signed in to the dashboard.
widgetRoutes.post('/widget/site-code', async (c) => {
  const { projectKey, code } = parse(SiteCodeRequestSchema, await readJson(c));
  const project = await widgetProject(c, projectKey);
  const who = await takeSiteCode(c.env, code, project.id, originHost(c.req.header('Origin')) ?? '');
  if (!who || !(await canUseProject(c.env, project, who.userId))) throw new ApiFailure('unauthorized', 'Sign in again');
  return c.json<MemberTokenResponse>(await memberSession(c.env, who.userId, project.id, who.sessionId));
});

widgetRoutes.post('/guest/session', async (c) => {
  const input = parse(GuestSessionRequestSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const link = await c.env.DB.prepare('SELECT id, revoked_at FROM review_links WHERE token_hash = ? AND project_id = ?')
    .bind(await sha256Hex(input.reviewToken), project.id)
    .first<{ id: string; revoked_at: string | null }>();
  if (!link) throw new ApiFailure('unauthorized', 'Unknown review link');
  if (link.revoked_at) throw new ApiFailure('link_revoked', 'This review link was revoked');

  // Without an address (a local run) only the limit per link applies.
  const ip = clientIp(c);
  const ipHash = ip === 'unknown' ? null : await sha256Hex(`${c.env.JWT_SECRET}:${ip}`);
  const recent = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM guests WHERE ip_hash = ?1 AND created_at > ?3) AS by_ip,
            (SELECT COUNT(*) FROM guests WHERE review_link_id = ?2 AND created_at > ?3) AS by_link`,
  )
    .bind(ipHash, link.id, new Date(Date.now() - 60 * 60 * 1000).toISOString())
    .first<{ by_ip: number; by_link: number }>();
  if ((recent?.by_ip ?? 0) >= GUEST_SESSIONS_PER_IP || (recent?.by_link ?? 0) >= GUEST_SESSIONS_PER_LINK) {
    throw new ApiFailure('rate_limited', 'This link was opened too many times. Try again in an hour.');
  }

  const guestId = crypto.randomUUID();
  await c.env.DB.prepare('INSERT INTO guests (id, project_id, review_link_id, ip_hash) VALUES (?, ?, ?, ?)')
    .bind(guestId, project.id, link.id, ipHash)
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
  // Never let in on the email alone, and never made a client either: the team signs in.
  if (input.email && (await isTeamEmail(c.env, project, input.email))) {
    throw new ApiFailure('team_email', 'This email is on the team. Sign in to comment.');
  }
  // Someone else may already comment under this email: the code shows that it is the same person.
  const taken = await needsEmailCode(c.env, project, principal, input.email);
  if (taken) {
    const subject = clientSubject(project.workspaceId, taken);
    if (!input.code) {
      const { code } = await issueCode(c.env, subject, clientIp(c));
      await sendGuestCode(c.env, taken, code);
      throw new ApiFailure('email_code', `We sent a 6-digit code to ${taken}. Enter it to go on.`);
    }
    if (!(await takeCode(c.env, subject, input.code))) throw new ApiFailure('validation', 'That code is wrong or has expired');
  }
  const me = await saveClientProfile(c.env, project, principal.guestId, input.displayName, input.email, taken !== null);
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

  if (principal.kind === 'guest') {
    const link = await c.env.DB.prepare('SELECT url_enc FROM review_links WHERE id = ? AND project_id = ? AND revoked_at IS NULL')
      .bind(principal.reviewLinkId, project.id)
      .first<{ url_enc: string | null }>();
    return c.json<ShareTokenResponse>({ reviewToken: await tokenOfLink(c.env, link?.url_enc) });
  }

  return c.json<ShareTokenResponse>({ reviewToken: await projectLinkToken(c.env, project, principal.userId) });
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

/** For the staging site: no invite links, which its scripts could read. */
const withoutLinks = ({ members, invites }: ProjectTeamResponse): ProjectTeamResponse => ({
  members,
  invites: invites.map((i) => ({ ...i, url: null })),
});

widgetRoutes.get('/team', async (c) => {
  const { project, userId } = await teamMember(c);
  return c.json<ProjectTeamResponse>(withoutLinks(await loadTeam(c.env, userId, project.id)));
});

// Inviting takes the dashboard. The widget's token can be read by any script of the site, and
// an invite would turn a copied token into lasting access. Widgets cached from before still ask.
widgetRoutes.post('/team/invites', async (c) => {
  await teamMember(c);
  throw new ApiFailure('forbidden', `To invite people, open this site in ${BRAND.name} and choose Share.`);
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
    keepVideosFresh(c, project.id, comments);
    return c.json<ListPagesResponse>({ pages, comments });
  }
  const path = pagePathOf(query.path);
  const [comments, unreadElsewhere] = await Promise.all([
    listPageComments(c.env, project.id, path, viewer),
    countUnreadElsewhere(c.env, project.id, path, viewer),
  ]);
  keepVideosFresh(c, project.id, comments);
  return c.json<ListCommentsResponse>({ comments, unreadElsewhere });
});

/** The next answer has what is finished since: an open widget asks every few seconds. */
function keepVideosFresh(c: Ctx, projectId: string, comments: CommentDTO[]) {
  if (comments.some((comment) => isPending(comment.video))) refreshInBackground(c.env, projectId);
}

// The caller has opened a thread, or marks everything as read.
widgetRoutes.post('/comments/read', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  await markRead(c.env, project.id, authorOf(principal), parse(MarkReadSchema, await readJson(c)));
  return c.json({ ok: true });
});

widgetRoutes.post('/comments', async (c) => {
  const input = parse(CreateCommentSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const author = authorOf(principal);

  if ((await recentWrites(c.env, author)) >= COMMENT_WRITES_PER_MINUTE) {
    throw new ApiFailure('rate_limited', 'Too many comments, try again in a minute');
  }
  if (principal.kind === 'guest' && (await recentGuestWrites(c.env, project.id)) >= GUEST_WRITES_PER_MINUTE) {
    throw new ApiFailure('rate_limited', 'Too many comments on this site, try again in a minute');
  }
  const imagePaths = input.imagePaths ?? [];
  let total = 0;
  for (const path of imagePaths) total += await requireOwnUpload(c.env, project.id, author, path);
  const files: NewFile[] = [];
  for (const { path, name } of input.files ?? []) {
    const size = await requireOwnUpload(c.env, project.id, author, path);
    files.push({ key: path, name, size });
    total += size;
  }
  if (total > ATTACHMENTS_MAX_BYTES) throw new ApiFailure('validation', `${TOO_LARGE} in one comment`);
  if (input.screenshotPath) await requireOwnUpload(c.env, project.id, author, input.screenshotPath);
  const { name, email: authorEmail } = await authorIdentity(c.env, principal);
  const autoText = input.recordingId ? await requireOwnRecording(c.env, project.id, author, input.recordingId) : '';
  // Without a note the comment says what it is until the words of the video are known.
  const body = input.body || autoText;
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
      files,
      mentions,
    });
    // A guest writes in a resolved thread when something is still wrong: it must not stay among what is done.
    const reopened = principal.kind === 'guest' && root.status === 'resolved';
    if (reopened) await reopenStatement(c.env, root.id, false).run();
    ping(root.number ?? 0, root.page_url);
    notifySlack(c.env, {
      projectId: project.id,
      projectName: project.name,
      number: root.number ?? 0,
      isReply: true,
      reopened,
      isGuest: principal.kind === 'guest',
      author: name,
      authorEmail,
      body: input.body,
      pageUrl: root.page_url,
      pagePath: root.page_path,
    });
    return c.json<CreateReplyResponse>({ reply, reopened }, 201);
  }

  const pageUrl = new URL(input.pageUrl);
  if (!sitesMatchUrl(project.allowedHosts, pageUrl)) {
    throw new ApiFailure('host_not_allowed', 'pageUrl is not on a staging host of the project');
  }
  pageUrl.hash = '';
  const comment = await insertRoot(c.env, {
    projectId: project.id,
    pageUrl: pageUrl.toString(),
    pagePath: pagePathOf(pageUrl.pathname),
    author,
    authorName: name,
    body,
    anchor: input.anchor,
    context: input.context,
    screenshotPath: input.screenshotPath ?? null,
    imagePaths,
    files,
    mentions,
  });
  if (input.recordingId) comment.video = await attachRecording(c.env, input.recordingId, comment.id, input.body ? null : autoText, input.moments ?? []);
  ping(comment.number, pageUrl.toString());
  notifySlack(c.env, {
    projectId: project.id,
    projectName: project.name,
    number: comment.number,
    isReply: false,
    isGuest: principal.kind === 'guest',
    author: name,
    authorEmail,
    body,
    pageUrl: pageUrl.toString(),
    pagePath: pagePathOf(pageUrl.pathname),
  });
  return c.json<CreateCommentResponse>({ comment }, 201);
});

// Author edits the body or attaches a screenshot once; members and clients change status, members mark a thread as in work (root comments only).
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
    if (principal.kind !== 'member') throw new ApiFailure('forbidden', 'Only the team can mark a comment as in work');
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

// An image as it is, or with `ext` a file of that kind.
widgetRoutes.post('/uploads', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const author = authorOf(await authenticateWidget(c.env, c.req.header('Authorization'), project));
  await limitUploads(c.env, author);
  const declared = Number(c.req.header('Content-Length') ?? '0');
  if (declared > ATTACHMENTS_MAX_BYTES) throw new ApiFailure('validation', TOO_LARGE);
  const screenshotPath = await storeUpload(c.env, project.id, author, await c.req.arrayBuffer(), c.req.query('ext'));
  return c.json<UploadResponse>({ screenshotPath }, 201);
});

// A place in the team's video account. The browser sends the file there itself: it is too large for the API.
widgetRoutes.post('/recordings', async (c) => {
  const input = parse(StartRecordingSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const principal = await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const { name } = await authorIdentity(c.env, principal);
  // The page that will send the file. widgetProject has checked that it is one of the site's.
  const origin = c.req.header('Origin') ?? '';
  return c.json<StartRecordingResponse>(await startRecording(c.env, project, authorOf(principal), name, input, origin), 201);
});

// The voice alone, to be written down.
widgetRoutes.post('/recordings/:id/voice', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const author = authorOf(await authenticateWidget(c.env, c.req.header('Authorization'), project));
  if (Number(c.req.header('Content-Length') ?? '0') > VOICE_MAX_BYTES) throw new ApiFailure('validation', 'The sound is too large');
  await hearVoice(c.env, project.id, author, c.req.param('id'), c.req.header('Content-Type') ?? '', await c.req.arrayBuffer());
  return c.json({ ok: true }, 202);
});

widgetRoutes.delete('/recordings/:id', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  const author = authorOf(await authenticateWidget(c.env, c.req.header('Authorization'), project));
  await discardRecording(c.env, project.id, author, c.req.param('id'));
  return c.json({ ok: true });
});

// Links for the pictures of a thread, by the paths of the two routes below, which stay for
// when a link does not work.
widgetRoutes.post('/image-links', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const { paths } = parse(ImageLinksRequestSchema, await readJson(c));
  const refs = paths.flatMap((path) => {
    const [, comment, part] = /^\/comments\/([\w-]+)\/(.+)$/.exec(path) ?? [];
    const position = imagePart(part ?? '');
    return comment && position !== undefined ? [{ path, project: project.id, comment, position }] : [];
  });
  return c.json(await imageLinks(c.env, refs, 'projects.id = ?', [project.id]));
});

// Streams the image after the auth check. The bucket itself is private.
widgetRoutes.get('/comments/:id/screenshot', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const row = await commentFor(c, project.id, c.req.param('id'));
  return sendImage(c, row.screenshot_path);
});

widgetRoutes.get('/comments/:id/:kind{images|files}/:position', async (c) => {
  const project = await widgetProject(c, projectKeyQuery(c));
  await authenticateWidget(c.env, c.req.header('Authorization'), project);
  const row = await commentFor(c, project.id, c.req.param('id'));
  const image = await c.env.DB.prepare('SELECT object_key FROM comment_images WHERE comment_id = ? AND position = ?')
    .bind(row.id, imagePosition(c))
    .first<{ object_key: string }>();
  return sendImage(c, image?.object_key);
});
