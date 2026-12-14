import {
  AnchorSchema,
  ContextSchema,
  type CommentDTO,
  type CommentReplyDTO,
  type CommentStatus,
  type InReviewDTO,
  type PageCount,
  type ProjectCommentRow,
  type ResolvedByDTO,
} from '@stagepin/shared/schemas';
import { browserLabel, deviceLabel, osLabel } from '@stagepin/shared/context';
import type { Env, WidgetPrincipal } from './env';
import { moveThreadToCurrent } from './versions';
import { avatarPath } from './profile';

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
  version_id: string | null;
  created_at: string;
  /** The member author's avatar version, looked up from users; null for guests. */
  author_avatar_v: string | null;
  /** The client profile of a guest author; null for members and for guests without an email. */
  author_client_id: string | null;
} & ResolverColumns;

/** Who resolved a thread (a member, looked up from users, or a client) and who put it in review. */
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
  if (row.resolved_by_guest) return { name: row.resolver_guest ?? 'Client', avatar: null };
  return null;
}

function inReview(row: ResolverColumns & { status: CommentStatus | null }): InReviewDTO | null {
  if (row.status !== 'open' || !row.review_at) return null;
  return { name: row.reviewer_name ?? 'the team', avatar: avatarPath(row.review_by, row.reviewer_avatar_v), at: row.review_at };
}

/** A guest's clientId lets the same client on another browser or device own their comments. */
export type Author = { userId: string } | { guestId: string; clientId?: string | null };

const RESOLVER = `(SELECT COALESCE(ru.display_name, split_part(ru.email, '@', 1)) FROM users ru WHERE ru.id = comments.resolved_by) AS resolver_member,
  (SELECT ru.avatar_updated_at FROM users ru WHERE ru.id = comments.resolved_by) AS resolver_avatar_v,
  (SELECT rg.display_name FROM guests rg WHERE rg.id = comments.resolved_by_guest) AS resolver_guest,
  (SELECT COALESCE(rv.display_name, split_part(rv.email, '@', 1)) FROM users rv WHERE rv.id = comments.review_by) AS reviewer_name,
  (SELECT rv.avatar_updated_at FROM users rv WHERE rv.id = comments.review_by) AS reviewer_avatar_v`;

const COLUMNS = `id, project_id, parent_id, number, page_url, page_path, author_user_id, author_guest_id,
  author_name, body, status, resolved_at, anchor, context, screenshot_path, version_id, created_at,
  (SELECT u.avatar_updated_at FROM users u WHERE u.id = comments.author_user_id) AS author_avatar_v,
  (SELECT ag.client_id FROM guests ag WHERE ag.id = comments.author_guest_id) AS author_client_id,
  resolved_by, resolved_by_guest, review_by, review_at, ${RESOLVER}`;

// What the widget may see: not deleted, not archived, and not a reply of an archived thread.
const LIVE = `deleted_at IS NULL AND archived_at IS NULL
  AND (parent_id IS NULL OR parent_id NOT IN (SELECT id FROM comments WHERE archived_at IS NOT NULL))`;

export function authorOf(principal: WidgetPrincipal): Author {
  return principal.kind === 'member'
    ? { userId: principal.userId }
    : { guestId: principal.guestId, clientId: principal.clientId };
}

export function isMine(row: CommentRow, viewer: Author): boolean {
  if ('userId' in viewer) return row.author_user_id === viewer.userId;
  if (row.author_guest_id === viewer.guestId) return true;
  return !!viewer.clientId && row.author_client_id === viewer.clientId;
}

function parseContext(raw: string | null) {
  if (!raw) return null;
  const parsed = ContextSchema.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : null;
}

function toReply(row: CommentRow, viewer: Author): CommentReplyDTO {
  return {
    id: row.id,
    parentId: row.parent_id ?? '',
    authorName: row.author_name,
    authorKind: row.author_user_id ? 'member' : 'guest',
    authorAvatar: avatarPath(row.author_user_id, row.author_avatar_v),
    body: row.body,
    createdAt: row.created_at,
    mine: isMine(row, viewer),
  };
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
    createdAt: row.created_at,
    mine: isMine(row, viewer),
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

/** Root comments with their replies for one page of one version. Replies share the page_path of their root. */
export async function listPageComments(
  env: Env,
  projectId: string,
  pagePath: string,
  viewer: Author,
  versionId: string,
): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ? AND page_path = ? AND version_id = ? AND ${LIVE}
      ORDER BY created_at ASC`,
  )
    .bind(projectId, pagePath, versionId)
    .all<CommentRow>();
  return groupThreads(results, viewer);
}

export async function listAllComments(env: Env, projectId: string, viewer: Author, versionId: string): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments WHERE project_id = ? AND version_id = ? AND ${LIVE} ORDER BY created_at ASC`,
  )
    .bind(projectId, versionId)
    .all<CommentRow>();
  return groupThreads(results, viewer);
}

export async function listPages(env: Env, projectId: string, versionId: string): Promise<PageCount[]> {
  const { results } = await env.DB.prepare(
    `SELECT page_path AS "pagePath", MAX(page_url) AS "pageUrl",
            SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open, COUNT(*) AS total
       FROM comments
      WHERE project_id = ? AND version_id = ? AND parent_id IS NULL AND deleted_at IS NULL AND archived_at IS NULL
      GROUP BY page_path ORDER BY page_path`,
  )
    .bind(projectId, versionId)
    .all<PageCount>();
  return results;
}

/**
 * A comment of the project that the widget may see (not deleted, not archived). With a
 * version id, only a comment of that version: guests see the current version alone.
 */
export async function findComment(env: Env, projectId: string, id: string, versionId?: string): Promise<CommentRow | null> {
  const inVersion = versionId === undefined ? '' : ' AND version_id = ?';
  return env.DB.prepare(`SELECT ${COLUMNS} FROM comments WHERE id = ? AND project_id = ? AND ${LIVE}${inVersion}`)
    .bind(id, projectId, ...(versionId === undefined ? [] : [versionId]))
    .first<CommentRow>();
}

/** Dashboard: a thread with its replies, archived ones included. */
export async function loadDashboardThread(env: Env, projectId: string, rootId: string, viewer: Author): Promise<CommentDTO | null> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ?1 AND deleted_at IS NULL AND (id = ?2 OR parent_id = ?2)
      ORDER BY created_at ASC`,
  )
    .bind(projectId, rootId)
    .all<CommentRow>();
  return groupThreads(results, viewer)[0] ?? null;
}

/** The root comment with replies, as seen by `viewer`. */
export async function loadThread(env: Env, projectId: string, rootId: string, viewer: Author): Promise<CommentDTO | null> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ? AND ${LIVE} AND (id = ?2 OR parent_id = ?2)
      ORDER BY created_at ASC`,
  )
    .bind(projectId, rootId)
    .all<CommentRow>();
  return groupThreads(results, viewer)[0] ?? null;
}

export function replyDto(row: CommentRow, viewer: Author): CommentReplyDTO {
  return toReply(row, viewer);
}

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
  versionId: string;
};

/**
 * Inserts a root comment. Its number comes from the project's counter, taken in the same
 * statement: numbers are unique per project across all review links, never reused, and
 * concurrent posts queue on the project row instead of colliding.
 */
export async function insertRoot(env: Env, input: NewRoot): Promise<CommentDTO> {
  const row = await env.DB.prepare(
    `WITH seq AS (UPDATE projects SET comment_seq = comment_seq + 1 WHERE id = ? RETURNING comment_seq)
     INSERT INTO comments (id, project_id, parent_id, number, page_url, page_path, author_user_id, author_guest_id,
                           author_name, body, status, anchor, context, screenshot_path, version_id)
     SELECT ?, ?, NULL, seq.comment_seq, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?
       FROM seq
     RETURNING ${COLUMNS}`,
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
      input.versionId,
    )
    .first<CommentRow>();
  if (!row) throw new Error('Insert returned no row');
  return toRoot(row, [], input.author);
}

export type NewReply = {
  root: CommentRow;
  author: Author;
  authorName: string;
  body: string;
  context: unknown;
  screenshotPath: string | null;
};

export async function insertReply(env: Env, input: NewReply): Promise<CommentReplyDTO> {
  const row = await env.DB.prepare(
    `INSERT INTO comments (id, project_id, parent_id, page_url, page_path, author_user_id, author_guest_id,
                           author_name, body, context, screenshot_path, version_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${COLUMNS}`,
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
      input.root.version_id,
    )
    .first<CommentRow>();
  if (!row) throw new Error('Insert returned no row');
  return toReply(row, input.author);
}

/** Comment writes by one author in the last minute, for the per-token rate limit. */
export async function recentWrites(env: Env, author: Author): Promise<number> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const column = 'userId' in author ? 'author_user_id' : 'author_guest_id';
  const id = 'userId' in author ? author.userId : author.guestId;
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM comments WHERE ${column} = ? AND created_at > ?`)
    .bind(id, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Root comments across pages for the dashboard table. */
export async function listProjectCommentRows(env: Env, projectId: string): Promise<ProjectCommentRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.number, c.page_url, c.page_path, c.author_name, c.body, c.status, c.context, c.archived_at, c.created_at,
            c.resolved_at, c.resolved_by, c.resolved_by_guest, c.review_by, c.review_at, ${RESOLVER.replaceAll('comments.', 'c.')},
            c.screenshot_path IS NOT NULL AS has_screenshot, c.author_user_id, u.avatar_updated_at AS author_avatar_v,
            cl.email AS author_email,
            (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id AND r.deleted_at IS NULL) AS replies,
            v.number AS version_number, v.name AS version_name
       FROM comments c
       LEFT JOIN versions v ON v.id = c.version_id
       LEFT JOIN users u ON u.id = c.author_user_id
       LEFT JOIN guests g ON g.id = c.author_guest_id
       LEFT JOIN clients cl ON cl.id = g.client_id
      WHERE c.project_id = ? AND c.parent_id IS NULL AND c.deleted_at IS NULL
      ORDER BY c.number DESC`,
  )
    .bind(projectId)
    .all<{
      id: string;
      number: number;
      page_url: string;
      page_path: string;
      author_name: string;
      body: string;
      status: CommentStatus;
      context: string | null;
      archived_at: string | null;
      created_at: string;
      has_screenshot: boolean;
      author_user_id: string | null;
      author_avatar_v: string | null;
      author_email: string | null;
      replies: number;
      version_number: number | null;
      version_name: string | null;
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
      archivedAt: r.archived_at,
      replies: r.replies,
      hasScreenshot: r.has_screenshot,
      createdAt: r.created_at,
      ...(r.version_number === null ? {} : { versionNumber: r.version_number, versionName: r.version_name ?? '' }),
    };
  });
}

/**
 * Opens a resolved thread again. It needs work again, so a mark from before it was
 * resolved goes too, unless `keepReview` takes a resolve back.
 */
export function reopenStatement(env: Env, id: string, keepReview: boolean) {
  const review = keepReview ? '' : ', review_by = NULL, review_at = NULL';
  return env.DB.prepare(
    `UPDATE comments SET status = 'open', resolved_by = NULL, resolved_by_guest = NULL, resolved_at = NULL${review} WHERE id = ?`,
  ).bind(id);
}

/** Puts an open thread in review or takes it out. Who did it first stays on record. */
export function reviewStatement(env: Env, id: string, userId: string, on: boolean) {
  return on
    ? env.DB.prepare(
        "UPDATE comments SET review_by = ?, review_at = ? WHERE id = ? AND status = 'open' AND review_at IS NULL",
      ).bind(userId, new Date().toISOString(), id)
    : env.DB.prepare("UPDATE comments SET review_by = NULL, review_at = NULL WHERE id = ? AND status = 'open'").bind(id);
}

/**
 * Dashboard actions on a root comment: resolve or reopen, put in review (same effect as in the widget),
 * archive or restore. Returns false when the project has no such root comment.
 */
export async function updateRootComment(
  env: Env,
  projectId: string,
  id: string,
  userId: string,
  input: { status?: CommentStatus | undefined; inReview?: boolean | undefined; archived?: boolean | undefined },
): Promise<boolean> {
  const row = await env.DB.prepare(
    'SELECT status, archived_at FROM comments WHERE id = ? AND project_id = ? AND parent_id IS NULL AND deleted_at IS NULL',
  )
    .bind(id, projectId)
    .first<{ status: CommentStatus; archived_at: string | null }>();
  if (!row) return false;
  const now = new Date().toISOString();
  const statements = [];
  if (input.status === 'resolved' && row.status !== 'resolved') {
    statements.push(
      env.DB.prepare("UPDATE comments SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE id = ?").bind(userId, now, id),
    );
  } else if (input.status === 'open' && row.status !== 'open') {
    statements.push(reopenStatement(env, id, input.inReview === true));
    statements.push(await moveThreadToCurrent(env, projectId, id));
  }
  if (input.inReview !== undefined) statements.push(reviewStatement(env, id, userId, input.inReview));
  if (input.archived === true && !row.archived_at) {
    statements.push(env.DB.prepare('UPDATE comments SET archived_at = ? WHERE id = ?').bind(now, id));
  } else if (input.archived === false && row.archived_at) {
    statements.push(env.DB.prepare('UPDATE comments SET archived_at = NULL WHERE id = ?').bind(id));
  }
  if (statements.length > 0) await env.DB.batch(statements);
  return true;
}
