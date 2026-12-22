import { screenshotStore } from './storage';
import { SCREENSHOT_MAX_BYTES, SCREENSHOT_TYPES } from '@stagepin/shared/schemas';
import type { Author } from './comments';
import type { Env } from './env';
import { ApiFailure } from './errors';
import type { Ctx } from './http';

/** An upload no comment uses, neither as its screenshot nor among its images, and no site card. */
export const UNATTACHED = `NOT EXISTS (SELECT 1 FROM comments WHERE screenshot_path = uploads.object_key)
  AND NOT EXISTS (SELECT 1 FROM comment_images WHERE comment_images.object_key = uploads.object_key)
  AND NOT EXISTS (SELECT 1 FROM projects WHERE projects.preview_shot_path = uploads.object_key)`;

// A comment may take six: five images and the automatic screenshot.
export const UPLOADS_PER_MINUTE = 30;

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

export async function recentUploads(env: Env, author: Author): Promise<number> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const [userId, guestId] = authorColumns(author);
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM uploads
      WHERE created_at > ? AND (uploader_user_id = ? OR uploader_guest_id = ?)`,
  )
    .bind(since, userId, guestId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function storeUpload(env: Env, projectId: string, author: Author, body: ArrayBuffer): Promise<string> {
  if (body.byteLength === 0) throw new ApiFailure('validation', 'Empty upload');
  if (body.byteLength > SCREENSHOT_MAX_BYTES) throw new ApiFailure('validation', 'Images must be 5 MB or smaller');
  const type = sniffImage(new Uint8Array(body, 0, Math.min(16, body.byteLength)));
  if (!type) throw new ApiFailure('validation', 'Only PNG, JPEG and WebP images are accepted');

  const key = `${projectId}/${crypto.randomUUID()}.${SCREENSHOT_TYPES[type]}`;
  await screenshotStore(env).put(key, body, type);
  const [userId, guestId] = authorColumns(author);
  await env.DB.prepare(
    `INSERT INTO uploads (id, project_id, object_key, uploader_user_id, uploader_guest_id, content_type, size)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), projectId, key, userId, guestId, type, body.byteLength)
    .run();
  return key;
}

/** A comment may only attach an image its author uploaded to the same project, once. */
export async function requireOwnUpload(env: Env, projectId: string, author: Author, key: string): Promise<void> {
  const [userId, guestId] = authorColumns(author);
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM uploads
      WHERE object_key = ? AND project_id = ? AND (uploader_user_id = ? OR uploader_guest_id = ?)
        AND ${UNATTACHED}`,
  )
    .bind(key, projectId, userId, guestId)
    .first<{ ok: number }>();
  if (!row) throw new ApiFailure('validation', 'Unknown screenshot');
}

/** Streams a stored image after the caller's access check. The bucket itself is private. */
export async function sendImage(c: Ctx, key: string | null | undefined): Promise<Response> {
  const object = key ? await screenshotStore(c.env).get(key) : null;
  if (!object) throw new ApiFailure('validation', 'No such image');
  return c.body(object.body, 200, {
    'Content-Type': object.contentType,
    // The image behind an address never changes, so the browser need not ask again.
    'Cache-Control': 'private, max-age=604800, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
}

/** The `:position` of an image route; anything but a position an image can have finds none. */
export function imagePosition(c: Ctx): number {
  const raw = c.req.param('position') ?? '';
  return /^\d$/.test(raw) ? Number(raw) : -1;
}
