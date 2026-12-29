import { screenshotStore } from './storage';
import type { ImageLinksResponse } from '@stagepin/shared/image-links';
import { ATTACHMENTS_MAX_BYTES, isFileType } from '@stagepin/shared/attachments';
import { fileProblem } from '@stagepin/shared/file-check';
import { SCREENSHOT_TYPES } from '@stagepin/shared/schemas';
import type { Author } from './comments';
import type { Env } from './env';
import { ApiFailure } from './errors';
import type { Ctx } from './http';
import { requireFileRoom } from './plans';

/** An upload no comment uses, neither as its screenshot nor among its images, and no site card. */
export const UNATTACHED = `NOT EXISTS (SELECT 1 FROM comments WHERE screenshot_path = uploads.object_key)
  AND NOT EXISTS (SELECT 1 FROM comment_images WHERE comment_images.object_key = uploads.object_key)
  AND NOT EXISTS (SELECT 1 FROM projects WHERE projects.preview_shot_path = uploads.object_key)`;

// A comment may take six: five files and the automatic screenshot.
const UPLOADS_PER_MINUTE = 30;
const UPLOAD_BYTES_PER_MINUTE = 5 * ATTACHMENTS_MAX_BYTES;

type ImageType = keyof typeof SCREENSHOT_TYPES;

/** Detects PNG, JPEG or WebP from the first bytes, ignoring the declared type. */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png';
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function authorColumns(author: Author): [string | null, string | null] {
  return 'userId' in author ? [author.userId, null] : [null, author.guestId];
}

/** Throws when the author has sent too many files, or too much in them, in the last minute. */
export async function limitUploads(env: Env, author: Author): Promise<void> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const [userId, guestId] = authorColumns(author);
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(size), 0)::int AS bytes FROM uploads
      WHERE created_at > ? AND (uploader_user_id = ? OR uploader_guest_id = ?)`,
  )
    .bind(since, userId, guestId)
    .first<{ n: number; bytes: number }>();
  if (row && (row.n >= UPLOADS_PER_MINUTE || row.bytes >= UPLOAD_BYTES_PER_MINUTE)) {
    throw new ApiFailure('rate_limited', 'Too many uploads, try again in a minute');
  }
}

/**
 * The files a browser shows by itself, with the type it needs for that. Any other is stored without
 * one, so that a browser never runs it: an SVG can hold scripts.
 */
const SHOWN_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};

export const TOO_LARGE = 'Files can take up to 10 MB';

/** What to store the upload as. Without an extension it has to be a picture, by its own bytes. */
function kindOf(body: ArrayBuffer, extension: string | undefined): { type: string; extension: string } {
  if (extension !== undefined) {
    if (!isFileType(extension)) throw new ApiFailure('validation', 'This type of file is not accepted');
    const problem = fileProblem(new Uint8Array(body), extension);
    if (problem) throw new ApiFailure('validation', `The file ${problem}`);
    return { type: SHOWN_TYPES[extension] ?? 'application/octet-stream', extension };
  }
  const type = sniffImage(new Uint8Array(body, 0, Math.min(16, body.byteLength)));
  if (!type) throw new ApiFailure('validation', 'Only PNG, JPEG and WebP images are accepted');
  return { type, extension: SCREENSHOT_TYPES[type] };
}

export async function storeUpload(env: Env, projectId: string, author: Author, body: ArrayBuffer, extension?: string): Promise<string> {
  if (body.byteLength === 0) throw new ApiFailure('validation', 'Empty upload');
  if (body.byteLength > ATTACHMENTS_MAX_BYTES) throw new ApiFailure('validation', TOO_LARGE);
  const kind = kindOf(body, extension);
  await requireFileRoom(env, projectId, body.byteLength);

  const key = `${projectId}/${crypto.randomUUID()}.${kind.extension}`;
  await screenshotStore(env).put(key, body, kind.type);
  const [userId, guestId] = authorColumns(author);
  await env.DB.prepare(
    `INSERT INTO uploads (id, project_id, object_key, uploader_user_id, uploader_guest_id, content_type, size)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), projectId, key, userId, guestId, kind.type, body.byteLength)
    .run();
  return key;
}

/** A comment may only attach what its author uploaded to the same project, once. Returns its size. */
export async function requireOwnUpload(env: Env, projectId: string, author: Author, key: string): Promise<number> {
  const [userId, guestId] = authorColumns(author);
  const row = await env.DB.prepare(
    `SELECT size FROM uploads
      WHERE object_key = ? AND project_id = ? AND (uploader_user_id = ? OR uploader_guest_id = ?)
        AND ${UNATTACHED}`,
  )
    .bind(key, projectId, userId, guestId)
    .first<{ size: number }>();
  if (!row) throw new ApiFailure('validation', 'Unknown file');
  return row.size;
}

/** Streams a stored image or file after the caller's access check. The bucket itself is private. */
export async function sendImage(c: Ctx, key: string | null | undefined): Promise<Response> {
  const object = key ? await screenshotStore(c.env).get(key) : null;
  if (!object) throw new ApiFailure('validation', 'No such file');
  return c.body(object.body, 200, {
    'Content-Type': object.contentType,
    // The image behind an address never changes, so the browser need not ask again.
    'Cache-Control': 'private, max-age=604800, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
}

/** Long enough for a slow connection to start the download; the browser keeps the picture, not the link. */
const LINK_SECONDS = 10 * 60;

/** Which picture a path asks for. Without a comment it is the site card's, without a position the screenshot. */
export type ImageRef = { path: string; project: string; comment: string | null; position: number | null };

/** The end of a path under its comment: `screenshot`, `images/0` or `files/1`, which share the positions. Undefined for anything else. */
export function imagePart(part: string): number | null | undefined {
  if (part === 'screenshot') return null;
  const position = /^(?:images|files)\/(\d)$/.exec(part)?.[1];
  return position === undefined ? undefined : Number(position);
}

/**
 * Links straight to the storage for the pictures in `refs`, in one query and one request, so
 * a page of thumbnails does not take a function call each. `access` is an SQL condition on
 * `projects` that holds for the sites the caller may see; other pictures get no link. The links
 * work for `seconds`.
 */
export async function imageLinks(env: Env, refs: ImageRef[], access: string, values: string[], seconds = LINK_SECONDS): Promise<ImageLinksResponse> {
  if (refs.length === 0) return { links: {} };
  const { results } = await env.DB.prepare(
    `SELECT r.path, CASE WHEN r.comment IS NULL THEN projects.preview_shot_path
                         WHEN r.position IS NULL THEN comments.screenshot_path
                         ELSE comment_images.object_key END AS object_key
       FROM jsonb_to_recordset(?::text::jsonb) AS r(path TEXT, project TEXT, comment TEXT, position INTEGER)
       JOIN projects ON projects.id = r.project
       LEFT JOIN comments ON comments.id = r.comment AND comments.project_id = projects.id
       LEFT JOIN comment_images ON comment_images.comment_id = comments.id AND comment_images.position = r.position
      WHERE ${access}`,
  )
    .bind(JSON.stringify(refs), ...values)
    .all<{ path: string; object_key: string | null }>();
  const found = results.flatMap((r) => (r.object_key ? [{ path: r.path, key: r.object_key }] : []));
  const signed = await screenshotStore(env).links([...new Set(found.map((f) => f.key))], seconds);
  return { links: Object.fromEntries(found.flatMap(({ path, key }) => (signed.has(key) ? [[path, signed.get(key)!]] : []))) };
}

/** The `:position` of an image or a file; anything but a position it can have finds none. */
export function imagePosition(c: Ctx): number {
  const raw = c.req.param('position') ?? '';
  return /^\d$/.test(raw) ? Number(raw) : -1;
}
