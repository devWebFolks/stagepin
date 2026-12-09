import { AnchorSchema, type CommentDTO, type CommentReplyDTO, type CommentStatus, type PageCount } from '@stagepin/shared/schemas';
import type { Env } from './env';

type CommentRow = {
  id: string;
  parent_id: string | null;
  number: number | null;
  page_url: string;
  page_path: string;
  author_name: string;
  body: string;
  status: CommentStatus | null;
  anchor: string | null;
  created_at: string;
};

const COLUMNS = 'id, parent_id, number, page_url, page_path, author_name, body, status, anchor, created_at';

function toReply(row: CommentRow): CommentReplyDTO {
  return {
    id: row.id,
    parentId: row.parent_id ?? '',
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
  };
}

function toRoot(row: CommentRow, replies: CommentReplyDTO[]): CommentDTO {
  return {
    id: row.id,
    number: row.number ?? 0,
    pageUrl: row.page_url,
    pagePath: row.page_path,
    authorName: row.author_name,
    body: row.body,
    status: row.status ?? 'open',
    anchor: AnchorSchema.parse(JSON.parse(row.anchor ?? 'null')),
    createdAt: row.created_at,
    replies,
  };
}

/** Root comments with their replies for one page. Replies share the page_path of their root. */
export async function listPageComments(env: Env, projectId: string, pagePath: string): Promise<CommentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM comments
      WHERE project_id = ? AND page_path = ? AND deleted_at IS NULL
      ORDER BY created_at ASC`,
  )
    .bind(projectId, pagePath)
    .all<CommentRow>();
  return groupThreads(results);
}

function groupThreads(rows: CommentRow[]): CommentDTO[] {
  const replies = new Map<string, CommentReplyDTO[]>();
  for (const row of rows) {
    if (!row.parent_id) continue;
    const list = replies.get(row.parent_id) ?? [];
    list.push(toReply(row));
    replies.set(row.parent_id, list);
  }
  return rows
    .filter((row) => row.parent_id === null)
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
    .map((row) => toRoot(row, replies.get(row.id) ?? []));
}

export async function listPages(env: Env, projectId: string): Promise<PageCount[]> {
  const { results } = await env.DB.prepare(
    `SELECT page_path AS pagePath, MAX(page_url) AS pageUrl,
            SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open, COUNT(*) AS total
       FROM comments
      WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL
      GROUP BY page_path ORDER BY page_path`,
  )
    .bind(projectId)
    .all<PageCount>();
  return results;
}

export type NewRoot = {
  projectId: string;
  pageUrl: string;
  pagePath: string;
  author: { userId: string } | { guestId: string };
  authorName: string;
  body: string;
  anchor: unknown;
};

/** Inserts a root comment; the per-project number is assigned in the same statement. */
export async function insertRoot(env: Env, input: NewRoot): Promise<CommentDTO> {
  const row = await env.DB.prepare(
    `INSERT INTO comments (id, project_id, parent_id, number, page_url, page_path,
                           author_user_id, author_guest_id, author_name, body, status, anchor)
     SELECT ?, ?, NULL, COALESCE(MAX(number), 0) + 1, ?, ?, ?, ?, ?, ?, 'open', ?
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
      input.projectId,
    )
    .first<CommentRow>();
  if (!row) throw new Error('Insert returned no row');
  return toRoot(row, []);
}

/** Comment writes by one author in the last minute, for the per-token rate limit. */
export async function recentWrites(env: Env, author: { userId: string } | { guestId: string }): Promise<number> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const column = 'userId' in author ? 'author_user_id' : 'author_guest_id';
  const id = 'userId' in author ? author.userId : author.guestId;
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM comments WHERE ${column} = ? AND created_at > ?`)
    .bind(id, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
