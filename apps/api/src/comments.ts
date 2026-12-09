import {
  AnchorSchema,
  ContextSchema,
  type CommentDTO,
  type CommentReplyDTO,
  type CommentStatus,
  type PageCount,
  type ProjectCommentRow,
} from '@stagepin/shared/schemas';
import { browserLabel, deviceLabel, osLabel } from '@stagepin/shared/context';
import type { Env, WidgetPrincipal } from './env';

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
  created_at: string;
};

export type Author = { userId: string } | { guestId: string };

const COLUMNS = `id, project_id, parent_id, number, page_url, page_path, author_user_id, author_guest_id,
  author_name, body, status, resolved_at, anchor, context, screenshot_path, created_at`;

export function authorOf(principal: WidgetPrincipal): Author {
  return principal.kind === 'member' ? { userId: principal.userId } : { guestId: principal.guestId };
}

export function isMine(row: CommentRow, viewer: Author): boolean {
  return 'userId' in viewer ? row.author_user_id === viewer.userId : row.author_guest_id === viewer.guestId;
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
    body: row.body,
    status: row.status ?? 'open',
    resolvedAt: row.resolved_at,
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

/** Root comments with their replies for one page. Replies share the page_path of their root. */
export async function listPageComments(env: Env, projectId: string, pagePath: string, viewer: Author): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ? AND page_path = ? AND deleted_at IS NULL
      ORDER BY created_at ASC`,
  )
    .bind(projectId, pagePath)
    .all<CommentRow>();
  return groupThreads(results, viewer);
}

export async function listAllComments(env: Env, projectId: string, viewer: Author): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`,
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
      WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL
      GROUP BY page_path ORDER BY page_path`,
  )
    .bind(projectId)
    .all<PageCount>();
  return results;
}

/** A live (not deleted) comment of the project. */
export async function findComment(env: Env, projectId: string, id: string): Promise<CommentRow | null> {
  return env.DB.prepare(`SELECT ${COLUMNS} FROM comments WHERE id = ? AND project_id = ? AND deleted_at IS NULL`)
    .bind(id, projectId)
    .first<CommentRow>();
}

/** The root comment with replies, as seen by `viewer`. */
export async function loadThread(env: Env, projectId: string, rootId: string, viewer: Author): Promise<CommentDTO | null> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ? AND deleted_at IS NULL AND (id = ?2 OR parent_id = ?2)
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
};

/** Inserts a root comment; the per-project number is assigned in the same statement. */
export async function insertRoot(env: Env, input: NewRoot): Promise<CommentDTO> {
  const row = await env.DB.prepare(
    `INSERT INTO comments (id, project_id, parent_id, number, page_url, page_path,
                           author_user_id, author_guest_id, author_name, body, status, anchor, context, screenshot_path)
     SELECT ?, ?, NULL, COALESCE(MAX(number), 0) + 1, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?
       FROM comments WHERE project_id = ? AND parent_id IS NULL
     RETURNING ${COLUMNS}`,
  )
    .bind(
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
      input.projectId,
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
                           author_name, body, context, screenshot_path)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    `SELECT c.id, c.number, c.page_url, c.page_path, c.author_name, c.status, c.context, c.created_at,
            (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id AND r.deleted_at IS NULL) AS replies
       FROM comments c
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
      status: CommentStatus;
      context: string | null;
      created_at: string;
      replies: number;
    }>();
  return results.map((r) => {
    const context = parseContext(r.context);
    return {
      id: r.id,
      number: r.number,
      pageUrl: r.page_url,
      pagePath: r.page_path,
      authorName: r.author_name,
      status: r.status,
      viewport: context?.viewport ?? null,
      browser: context?.browser ? browserLabel(context) : null,
      os: context?.os ? osLabel(context) : null,
      device: context ? deviceLabel(context) : null,
      replies: r.replies,
      createdAt: r.created_at,
    };
  });
}
