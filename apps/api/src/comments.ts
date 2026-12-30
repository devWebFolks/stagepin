import type { FileDTO } from '@stagepin/shared/attachments';
import {
  AnchorSchema,
  ContextSchema,
  type CommentDTO,
  type CommentReplyDTO,
  type CommentStatus,
  type InReviewDTO,
  type MentionDTO,
  type PageCount,
  type ProjectCommentRow,
  type ResolvedByDTO,
} from '@stagepin/shared/schemas';
import { browserLabel, deviceLabel, osLabel, screenKind } from '@stagepin/shared/context';
import type { Env, WidgetPrincipal } from './env';
import type { Person } from './people';
import { avatarPath } from './profile';
import { VIDEO_COLUMN, videoDto } from './recordings';
import { readUntil, readerIds } from './reads';

export type CommentRow = {
  id: string;
  project_id: string;
  parent_id: string | null;
  number: number | null;
  page_url: string;
  page_path: string;
  author_user_id: string | null;
  author_guest_id: string | null;
  author_name: string;
  body: string;
  status: CommentStatus | null;
  resolved_at: string | null;
  anchor: string | null;
  context: string | null;
  screenshot_path: string | null;
  image_count: number;
  /** JSON list of FileDTO, or null. */
  files: string | null;
  /** What the recording is, see recordings.ts, or null. */
  video: string | null;
  /** JSON list of { id, name }, or null. */
  mentions: string | null;
  created_at: string;
  /** The member author's avatar version, looked up from users; null for guests. */
  author_avatar_v: string | null;
  /** The client profile of a guest author; null for members and for guests without an email. */
  author_client_id: string | null;
  /** What the viewer has read up to, only in lists made for a viewer. */
  read_until?: string;
} & ResolverColumns;

/** Who resolved a thread (a member, looked up from users, or a client) and who has it in work. */
type ResolverColumns = {
  resolved_by: string | null;
  resolver_member: string | null;
  resolver_avatar_v: string | null;
  resolved_by_guest: string | null;
  resolver_guest: string | null;
  review_by: string | null;
  review_at: string | null;
  reviewer_name: string | null;
  reviewer_avatar_v: string | null;
};

function resolvedBy(row: ResolverColumns & { status: CommentStatus | null }): ResolvedByDTO | null {
  if (row.status !== 'resolved') return null;
  if (row.resolver_member) return { name: row.resolver_member, avatar: avatarPath(row.resolved_by, row.resolver_avatar_v) };
  // A client may resolve before giving a name.
  if (row.resolved_by_guest) return { name: row.resolver_guest ?? 'Guest', avatar: null };
  return null;
}

function inReview(row: ResolverColumns & { status: CommentStatus | null }): InReviewDTO | null {
  if (row.status !== 'open' || !row.review_at) return null;
  return { name: row.reviewer_name ?? 'the team', avatar: avatarPath(row.review_by, row.reviewer_avatar_v), at: row.review_at };
}

/** A guest's clientId is who they are by email; `verified` lets them own what that client wrote on other devices. */
export type Author = { userId: string } | { guestId: string; clientId?: string | null; verified?: boolean };

const RESOLVER = `(SELECT COALESCE(ru.display_name, split_part(ru.email, '@', 1)) FROM users ru WHERE ru.id = comments.resolved_by) AS resolver_member,
  (SELECT ru.avatar_updated_at FROM users ru WHERE ru.id = comments.resolved_by) AS resolver_avatar_v,
  (SELECT rg.display_name FROM guests rg WHERE rg.id = comments.resolved_by_guest) AS resolver_guest,
  (SELECT COALESCE(rv.display_name, split_part(rv.email, '@', 1)) FROM users rv WHERE rv.id = comments.review_by) AS reviewer_name,
  (SELECT rv.avatar_updated_at FROM users rv WHERE rv.id = comments.review_by) AS reviewer_avatar_v`;

const COLUMNS = `id, project_id, parent_id, number, page_url, page_path, author_user_id, author_guest_id,
  author_name, body, status, resolved_at, anchor, context, screenshot_path, created_at,
  (SELECT COUNT(*) FROM comment_images ci WHERE ci.comment_id = comments.id AND ci.file_name IS NULL) AS image_count,
  (SELECT json_agg(json_build_object('path', 'files/' || ci.position, 'name', ci.file_name, 'size', up.size) ORDER BY ci.position)::text
     FROM comment_images ci JOIN uploads up ON up.object_key = ci.object_key
    WHERE ci.comment_id = comments.id AND ci.file_name IS NOT NULL) AS files,
  (SELECT json_agg(json_build_object('id', cm.person_id, 'name', cm.name))::text FROM comment_mentions cm WHERE cm.comment_id = comments.id) AS mentions,
  (SELECT u.avatar_updated_at FROM users u WHERE u.id = comments.author_user_id) AS author_avatar_v,
  (SELECT ag.client_id FROM guests ag WHERE ag.id = comments.author_guest_id) AS author_client_id,
  ${VIDEO_COLUMN},
  resolved_by, resolved_by_guest, review_by, review_at, ${RESOLVER}`;

export function authorOf(principal: WidgetPrincipal): Author {
  return principal.kind === 'member'
    ? { userId: principal.userId }
    : { guestId: principal.guestId, clientId: principal.clientId, verified: principal.verified };
}

export function isMine(row: CommentRow, viewer: Author): boolean {
  if ('userId' in viewer) return row.author_user_id === viewer.userId;
  if (row.author_guest_id === viewer.guestId) return true;
  return !!viewer.verified && !!viewer.clientId && row.author_client_id === viewer.clientId;
}

function parseContext(raw: string | null) {
  if (!raw) return null;
  const parsed = ContextSchema.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : null;
}

function mentionsOf(row: CommentRow, viewer: Author): MentionDTO[] {
  const me = 'userId' in viewer ? viewer.userId : viewer.clientId;
  const list = JSON.parse(row.mentions ?? '[]') as { id: string; name: string }[];
  return list.map(({ id, name }) => ({ name, isYou: id === me }));
}

function toReply(row: CommentRow, viewer: Author): CommentReplyDTO {
  return {
    id: row.id,
    parentId: row.parent_id ?? '',
    authorName: row.author_name,
    authorKind: row.author_user_id ? 'member' : 'guest',
    authorAvatar: avatarPath(row.author_user_id, row.author_avatar_v),
    body: row.body,
    imageCount: row.image_count,
    files: JSON.parse(row.files ?? '[]') as FileDTO[],
    mentions: mentionsOf(row, viewer),
    createdAt: row.created_at,
    mine: isMine(row, viewer),
  };
}

/** What others wrote since the viewer last read the thread. Without `read_until` the viewer has just written it. */
function unreadIn(row: CommentRow, replies: CommentReplyDTO[], viewer: Author) {
  const until = row.read_until;
  if (until === undefined) return { unread: false, newReplies: 0 };
  const isNew = (m: { createdAt: string; mine: boolean }) => !m.mine && m.createdAt > until;
  const news = replies.filter(isNew).length;
  const root = isNew({ createdAt: row.created_at, mine: isMine(row, viewer) });
  return { unread: root || news > 0, newReplies: root ? 0 : news };
}

function toRoot(row: CommentRow, replies: CommentReplyDTO[], viewer: Author): CommentDTO {
  return {
    id: row.id,
    number: row.number ?? 0,
    pageUrl: row.page_url,
    pagePath: row.page_path,
    authorName: row.author_name,
    authorKind: row.author_user_id ? 'member' : 'guest',
    authorAvatar: avatarPath(row.author_user_id, row.author_avatar_v),
    body: row.body,
    status: row.status ?? 'open',
    resolvedAt: row.resolved_at,
    resolvedBy: resolvedBy(row),
    inReview: inReview(row),
    anchor: AnchorSchema.parse(JSON.parse(row.anchor ?? 'null')),
    context: parseContext(row.context),
    hasScreenshot: row.screenshot_path !== null,
    video: videoDto(row.video, row.body),
    imageCount: row.image_count,
    files: JSON.parse(row.files ?? '[]') as FileDTO[],
    mentions: mentionsOf(row, viewer),
    createdAt: row.created_at,
    mine: isMine(row, viewer),
    ...unreadIn(row, replies, viewer),
    replies,
  };
}

function groupThreads(rows: CommentRow[], viewer: Author): CommentDTO[] {
  const replies = new Map<string, CommentReplyDTO[]>();
  for (const row of rows) {
    if (!row.parent_id) continue;
    const list = replies.get(row.parent_id) ?? [];
    list.push(toReply(row, viewer));
    replies.set(row.parent_id, list);
  }
  return rows
    .filter((row) => row.parent_id === null)
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
    .map((row) => toRoot(row, replies.get(row.id) ?? [], viewer));
}

/** Root comments with their replies for one page. Replies share the page_path of their root. */
export async function listPageComments(
  env: Env,
  projectId: string,
  pagePath: string,
  viewer: Author,
): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS}, ${readUntil('?1', '?2')} FROM comments
      WHERE project_id = ?3 AND page_path = ?4
      ORDER BY created_at ASC`,
  )
    .bind(...readerIds(viewer), projectId, pagePath)
    .all<CommentRow>();
  return groupThreads(results, viewer);
}

export async function listAllComments(env: Env, projectId: string, viewer: Author): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS}, ${readUntil('?1', '?2')} FROM comments WHERE project_id = ?3 ORDER BY created_at ASC`,
  )
    .bind(...readerIds(viewer), projectId)
    .all<CommentRow>();
  return groupThreads(results, viewer);
}

/** These root comments with their replies, in any status. Ids the project does not have are skipped. */
export async function listThreads(env: Env, projectId: string, ids: string[], viewer: Author): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ? AND COALESCE(parent_id, id) IN (SELECT jsonb_array_elements_text(?::text::jsonb))
      ORDER BY created_at ASC`,
  )
    .bind(projectId, JSON.stringify(ids))
    .all<CommentRow>();
  return groupThreads(results, viewer);
}

/** Threads that wait for work: open and not in work yet. */
export async function listOpenThreads(env: Env, projectId: string, viewer: Author): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ?1 AND COALESCE(parent_id, id) IN (
            SELECT id FROM comments WHERE project_id = ?1 AND parent_id IS NULL AND status = 'open' AND review_at IS NULL)
      ORDER BY created_at ASC`,
  )
    .bind(projectId)
    .all<CommentRow>();
  return groupThreads(results, viewer);
}

export async function listPages(env: Env, projectId: string): Promise<PageCount[]> {
  const { results } = await env.DB.prepare(
    `SELECT page_path AS "pagePath", MAX(page_url) AS "pageUrl",
            SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open, COUNT(*) AS total
       FROM comments
      WHERE project_id = ? AND parent_id IS NULL
      GROUP BY page_path ORDER BY page_path`,
  )
    .bind(projectId)
    .all<PageCount>();
  return results;
}

/** A comment or a reply of the project. */
export async function findComment(env: Env, projectId: string, id: string): Promise<CommentRow | null> {
  return env.DB.prepare(`SELECT ${COLUMNS} FROM comments WHERE id = ? AND project_id = ?`)
    .bind(id, projectId)
    .first<CommentRow>();
}

/** The root comment with replies, as seen by `viewer`. */
export async function loadThread(env: Env, projectId: string, rootId: string, viewer: Author): Promise<CommentDTO | null> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS}, ${readUntil('?1', '?2')} FROM comments
      WHERE project_id = ?3 AND (id = ?4 OR parent_id = ?4)
      ORDER BY created_at ASC`,
  )
    .bind(...readerIds(viewer), projectId, rootId)
    .all<CommentRow>();
  return groupThreads(results, viewer)[0] ?? null;
}

export function replyDto(row: CommentRow, viewer: Author): CommentReplyDTO {
  return toReply(row, viewer);
}

/**
 * The images, files and mentions of the comment in `saved`, inserted in the same statement, so it never loses them halfway,
 * and its line in the log that the rate limits count.
 * The parameters are ready JSON, hence `::text` first: postgres.js would encode a jsonb one again.
 */
const EXTRAS = `images AS (INSERT INTO comment_images (comment_id, position, object_key, file_name)
     SELECT saved.id, i.position, i.object_key, i.file_name
       FROM saved, jsonb_to_recordset(?::text::jsonb) AS i(position INTEGER, object_key TEXT, file_name TEXT)),
     pings AS (INSERT INTO comment_mentions (comment_id, person_id, user_id, client_id, name)
     SELECT saved.id, m.id, CASE WHEN m.member THEN m.id END, CASE WHEN NOT m.member THEN m.id END, m.name
       FROM saved, jsonb_to_recordset(?::text::jsonb) AS m(id TEXT, member BOOLEAN, name TEXT)),
     logged AS (INSERT INTO comment_log (author_id, pings)
     SELECT COALESCE(saved.author_user_id, saved.author_guest_id), ?::int FROM saved)`;

/** A file its author uploaded, by its key in the storage. */
export type NewFile = { key: string; name: string; size: number };

/** The files' positions follow the images'. */
type Extras = { imagePaths: string[]; files: NewFile[]; mentions: Person[] };

const extraValues = ({ imagePaths, files, mentions }: Extras) => [
  JSON.stringify(
    [...imagePaths.map((key) => ({ key, name: null })), ...files].map(({ key, name }, position) => ({ position, object_key: key, file_name: name })),
  ),
  JSON.stringify(mentions.map((m) => ({ id: m.id, member: m.isMember, name: m.name }))),
  mentions.length,
];

/** The statement cannot see the rows it has just inserted next to the comment. */
const withExtras = (row: CommentRow, { imagePaths, files, mentions }: Extras): CommentRow => ({
  ...row,
  image_count: imagePaths.length,
  files: JSON.stringify(files.map(({ name, size }, i): FileDTO => ({ path: `files/${imagePaths.length + i}`, name, size }))),
  mentions: JSON.stringify(mentions.map(({ id, name }) => ({ id, name }))),
});

export type NewRoot = {
  projectId: string;
  pageUrl: string;
  pagePath: string;
  author: Author;
  authorName: string;
  body: string;
  anchor: unknown;
  context: unknown;
  screenshotPath: string | null;
} & Extras;

/**
 * Inserts a root comment. Its number comes from the project's counter, taken in the same
 * statement: numbers are unique per project across all review links, never reused, and
 * concurrent posts queue on the project row instead of colliding.
 */
export async function insertRoot(env: Env, input: NewRoot): Promise<CommentDTO> {
  const row = await env.DB.prepare(
    `WITH seq AS (UPDATE projects SET comment_seq = comment_seq + 1 WHERE id = ? RETURNING comment_seq),
     saved AS (INSERT INTO comments (id, project_id, parent_id, number, page_url, page_path, author_user_id, author_guest_id,
                           author_name, body, status, anchor, context, screenshot_path)
     SELECT ?, ?, NULL, seq.comment_seq, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?
       FROM seq
     RETURNING ${COLUMNS}),
     ${EXTRAS}
     SELECT * FROM saved`,
  )
    .bind(
      input.projectId,
      crypto.randomUUID(),
      input.projectId,
      input.pageUrl,
      input.pagePath,
      'userId' in input.author ? input.author.userId : null,
      'guestId' in input.author ? input.author.guestId : null,
      input.authorName,
      input.body,
      JSON.stringify(input.anchor),
      input.context === undefined ? null : JSON.stringify(input.context),
      input.screenshotPath,
      ...extraValues(input),
    )
    .first<CommentRow>();
  if (!row) throw new Error('Insert returned no row');
  return toRoot(withExtras(row, input), [], input.author);
}

export type NewReply = {
  root: CommentRow;
  author: Author;
  authorName: string;
  body: string;
  context: unknown;
  screenshotPath: string | null;
} & Extras;

export async function insertReply(env: Env, input: NewReply): Promise<CommentReplyDTO> {
  const row = await env.DB.prepare(
    `WITH saved AS (INSERT INTO comments (id, project_id, parent_id, page_url, page_path, author_user_id, author_guest_id,
                           author_name, body, context, screenshot_path)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${COLUMNS}),
     ${EXTRAS}
     SELECT * FROM saved`,
  )
    .bind(
      crypto.randomUUID(),
      input.root.project_id,
      input.root.id,
      input.root.page_url,
      input.root.page_path,
      'userId' in input.author ? input.author.userId : null,
      'guestId' in input.author ? input.author.guestId : null,
      input.authorName,
      input.body,
      input.context === undefined ? null : JSON.stringify(input.context),
      input.screenshotPath,
      ...extraValues(input),
    )
    .first<CommentRow>();
  if (!row) throw new Error('Insert returned no row');
  return toReply(withExtras(row, input), input.author);
}

/** Comment writes by one author in the last minute, deleted ones too, for the per-token rate limit. */
export async function recentWrites(env: Env, author: Author): Promise<number> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM comment_log WHERE author_id = ? AND created_at > ?')
    .bind('userId' in author ? author.userId : author.guestId, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** What all guests of the site wrote in the last minute: many new sessions must not get around the limit per guest. */
export async function recentGuestWrites(env: Env, projectId: string): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE project_id = ? AND author_guest_id IS NOT NULL AND created_at > ?')
    .bind(projectId, new Date(Date.now() - 60_000).toISOString())
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Root comments across pages for the dashboard table, with what `userId` has not read. */
export async function listProjectCommentRows(env: Env, projectId: string, userId: string): Promise<ProjectCommentRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.number, c.page_url, c.page_path, c.author_name, c.body, c.status, c.context, c.created_at,
            c.resolved_at, c.resolved_by, c.resolved_by_guest, c.review_by, c.review_at, ${RESOLVER.replaceAll('comments.', 'c.')},
            c.screenshot_path IS NOT NULL AS has_screenshot,
            (SELECT COUNT(*) FROM comment_images ci WHERE ci.comment_id = c.id AND ci.file_name IS NULL) AS image_count,
            (SELECT v.seconds FROM recordings v WHERE v.comment_id = c.id) AS video_seconds,
            (SELECT COUNT(*) FROM comment_images ci WHERE ci.comment_id = c.id AND ci.file_name IS NOT NULL) AS file_count, c.author_user_id, u.avatar_updated_at AS author_avatar_v,
            cl.email AS author_email,
            (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id) AS replies,
            c.author_user_id IS DISTINCT FROM ?2 AND c.created_at > GREATEST(p.reads_since, cr.read_at) AS is_new,
            (SELECT COUNT(*) FROM comments r
              WHERE r.parent_id = c.id AND r.author_user_id IS DISTINCT FROM ?2 AND r.created_at > GREATEST(p.reads_since, cr.read_at)) AS new_replies
       FROM comments c
       JOIN projects p ON p.id = c.project_id
       LEFT JOIN comment_reads cr ON cr.comment_id = c.id AND cr.reader_id = ?2
       LEFT JOIN users u ON u.id = c.author_user_id
       LEFT JOIN guests g ON g.id = c.author_guest_id
       LEFT JOIN clients cl ON cl.id = g.client_id
      WHERE c.project_id = ?1 AND c.parent_id IS NULL
      ORDER BY c.number DESC`,
  )
    .bind(projectId, userId)
    .all<{
      id: string;
      number: number;
      page_url: string;
      page_path: string;
      author_name: string;
      body: string;
      status: CommentStatus;
      context: string | null;
      created_at: string;
      has_screenshot: boolean;
      image_count: number;
      file_count: number;
      video_seconds: number | null;
      author_user_id: string | null;
      author_avatar_v: string | null;
      author_email: string | null;
      replies: number;
      is_new: boolean;
      new_replies: number;
      resolved_at: string | null;
    } & ResolverColumns>();
  return results.map((r) => {
    const context = parseContext(r.context);
    return {
      id: r.id,
      number: r.number,
      pageUrl: r.page_url,
      pagePath: r.page_path,
      authorName: r.author_name,
      authorAvatar: avatarPath(r.author_user_id, r.author_avatar_v),
      authorEmail: r.author_email,
      body: r.body,
      status: r.status,
      resolvedAt: r.resolved_at,
      resolvedBy: resolvedBy(r),
      inReview: inReview(r),
      viewport: context?.viewport ?? null,
      browser: context?.browser ? browserLabel(context) : null,
      os: context?.os ? osLabel(context) : null,
      device: context ? deviceLabel(context) : null,
      screen: context ? screenKind(context.deviceType, context.viewport.w) : null,
      replies: r.replies,
      hasScreenshot: r.has_screenshot,
      imageCount: r.image_count,
      fileCount: r.file_count,
      videoSeconds: r.video_seconds,
      createdAt: r.created_at,
      unread: r.is_new || r.new_replies > 0,
      newReplies: r.is_new ? 0 : r.new_replies,
    };
  });
}

/**
 * Opens a resolved thread again. It needs work again, so a mark from before it was
 * resolved goes too, unless `keepReview` takes a resolve back.
 */
export function reopenStatement(env: Env, id: string, keepReview: boolean) {
  return env.DB.prepare(`UPDATE comments SET ${reopenSet(keepReview)} WHERE id = ?`).bind(id);
}

const reopenSet = (keepReview: boolean) =>
  `status = 'open', resolved_by = NULL, resolved_by_guest = NULL, resolved_at = NULL${keepReview ? '' : ', review_by = NULL, review_at = NULL'}`;

/** Marks an open thread as in work or takes that back. Who did it first stays on record. */
export function reviewStatement(env: Env, id: string, userId: string, on: boolean) {
  return on
    ? env.DB.prepare(
        "UPDATE comments SET review_by = ?, review_at = ? WHERE id = ? AND status = 'open' AND review_at IS NULL",
      ).bind(userId, new Date().toISOString(), id)
    : env.DB.prepare("UPDATE comments SET review_by = NULL, review_at = NULL WHERE id = ? AND status = 'open'").bind(id);
}

/**
 * Dashboard actions on root comments: resolve or reopen, mark as in work (same effect as in the
 * widget). A fixed number of statements however many comments there are; ids the project does
 * not have are skipped.
 */
export async function updateRootComments(
  env: Env,
  projectId: string,
  ids: string[],
  userId: string,
  input: { status?: CommentStatus | undefined; inReview?: boolean | undefined },
): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const where = `project_id = ? AND parent_id IS NULL AND id IN (${unique.map(() => '?').join(', ')})`;
  const now = new Date().toISOString();
  const statements = [];
  if (input.status === 'resolved') {
    statements.push(
      env.DB.prepare(`UPDATE comments SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE ${where} AND status <> 'resolved'`).bind(
        userId,
        now,
        projectId,
        ...unique,
      ),
    );
  } else if (input.status === 'open') {
    statements.push(
      env.DB.prepare(`UPDATE comments SET ${reopenSet(input.inReview === true)} WHERE ${where} AND status <> 'open'`).bind(projectId, ...unique),
    );
  }
  if (input.inReview === true) {
    statements.push(
      env.DB.prepare(`UPDATE comments SET review_by = ?, review_at = ? WHERE ${where} AND status = 'open' AND review_at IS NULL`).bind(
        userId,
        now,
        projectId,
        ...unique,
      ),
    );
  } else if (input.inReview === false) {
    statements.push(
      env.DB.prepare(`UPDATE comments SET review_by = NULL, review_at = NULL WHERE ${where} AND status = 'open'`).bind(projectId, ...unique),
    );
  }
  if (statements.length > 0) await env.DB.batch(statements);
}
