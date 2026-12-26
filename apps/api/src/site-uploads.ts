import { SITE_PACK_MAX_BYTES, type HostedSiteResponse } from '@stagepin/shared/site-pack';
import type { ProjectDTO, StartUploadInput, StartUploadResponse } from '@stagepin/shared/schemas';
import { nowIso } from './crypto';
import { markWidgetSeen } from './projects';
import type { Env } from './env';
import { ApiFailure } from './errors';
import { lockStatement } from './limits';
import { siteStore } from './storage';

// Sites uploaded as a .zip. The API never unpacks or reads them: it keeps the bytes and gives out links.

const MB = 1024 * 1024;
/** The free storage holds 1 GB, for comment files as well. */
const ALL_SITES_MAX_BYTES = 700 * MB;
const WORKSPACE_MAX_BYTES = 200 * MB;
/** An upload counts as the largest one until it is checked: its link takes a file of any size up to that. */
const COUNTED = `CASE WHEN u.ready_at IS NULL THEN ${SITE_PACK_MAX_BYTES} ELSE u.size END`;
/** The worker asks again long before a link ends. */
const LINK_SECONDS = 60 * 60;

/** Anyone can sign up, and a stranger's page on our domain could give the domain a bad name. */
export function mayUpload(env: Pick<Env, 'SITES_URL' | 'SITES_USERS'>, email: string): boolean {
  const allowed = (env.SITES_USERS ?? '').toLowerCase().split(',').map((e) => e.trim());
  return !!env.SITES_URL && (allowed.includes('*') || allowed.includes(email.toLowerCase()));
}

export function requireUploads(env: Env, email: string): void {
  if (!mayUpload(env, email)) throw new ApiFailure('validation', 'Uploading a site is not available for this account yet');
}

/** `STAGEPIN_SITES_URL`, such as https://*-preview.example.com, with the site's own name in place of the star. */
export function newHostedOrigin(sitesUrl: string, name: string): URL {
  const words = name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
  const slug = words.slice(0, 30).replace(/^-+|-+$/g, '') || 'site';
  // Whoever has the address can open the site, so it must not be one to guess.
  const random = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 32).toString(32)).join('');
  return new URL(sitesUrl.replace('*', `${slug}-${random}`));
}

/** Room for a new version of the site. Gives the link to send the file to. */
export async function startUpload(env: Env, project: ProjectDTO, workspaceId: string, userId: string, input: StartUploadInput): Promise<StartUploadResponse> {
  if (!project.hosted) throw new ApiFailure('validation', 'This site is not hosted by us');
  if (project.archivedAt) throw new ApiFailure('validation', 'Restore the site first');
  // What an earlier try left behind.
  await dropUploads(env, 'project_id = ? AND ready_at IS NULL', [project.id]);

  const id = crypto.randomUUID();
  const key = `${project.id}/${id}`;
  // The version being replaced goes away afterwards, so it does not count.
  const [, saved] = await env.DB.batch<{ id: string }>([
    lockStatement(env, 'site-uploads'),
    env.DB.prepare(
      `INSERT INTO site_uploads (id, project_id, object_key, file_name, size, index_start, created_by)
       SELECT ?1, ?2, ?3, ?4, ?5::int, ?6::int, ?7
        WHERE (SELECT COALESCE(SUM(${COUNTED}), 0) FROM site_uploads u WHERE u.project_id <> ?2) + ?5::int <= ?8::bigint
          AND (SELECT COALESCE(SUM(${COUNTED}), 0) FROM site_uploads u JOIN projects p ON p.id = u.project_id
                WHERE p.workspace_id = ?9 AND p.id <> ?2) + ?5::int <= ?10::bigint
       RETURNING id`,
    ).bind(id, project.id, key, input.fileName, input.size, input.indexStart, userId, ALL_SITES_MAX_BYTES, workspaceId, WORKSPACE_MAX_BYTES),
  ]);
  if (!saved?.results.length) {
    throw new ApiFailure('validation', `Uploaded sites can take up to ${WORKSPACE_MAX_BYTES / MB} MB together, and there is no room for this one`);
  }
  return { id, uploadUrl: await siteStore(env).uploadLink(key) };
}

/** The file has been sent: from now on people see this version. */
export async function finishUpload(env: Env, projectId: string, uploadId: string): Promise<void> {
  const row = await env.DB.prepare('SELECT object_key, size, ready_at FROM site_uploads WHERE id = ? AND project_id = ?')
    .bind(uploadId, projectId)
    .first<{ object_key: string; size: number; ready_at: string | null }>();
  if (!row) throw new ApiFailure('validation', 'This upload is no longer there. Start again.');
  if (row.ready_at) return; // asked twice
  // The limits went by the size the browser gave, so the file has to have it.
  if ((await siteStore(env).size(row.object_key)) !== row.size) {
    throw new ApiFailure('validation', 'The file did not arrive whole. Try again.');
  }
  await env.DB.prepare('UPDATE site_uploads SET ready_at = ? WHERE id = ?').bind(nowIso(), uploadId).run();
  // The widget is in every page already.
  await markWidgetSeen(env, projectId);
  try {
    await dropUploads(env, 'project_id = ? AND id <> ?', [projectId, uploadId]);
  } catch (error) {
    console.error('[sites] old version left for the daily job', error);
  }
}

/** For the worker: the version to show on a host, with a link to its pack. */
export async function hostedSite(env: Env, host: string): Promise<HostedSiteResponse> {
  const row = await env.DB.prepare(
    `SELECT p.archived_at, u.id, u.object_key, u.size, u.index_start
       FROM projects p JOIN site_uploads u ON u.project_id = p.id AND u.ready_at IS NOT NULL
      WHERE p.hosted_host = ? ORDER BY u.ready_at DESC LIMIT 1`,
  )
    .bind(host)
    .first<{ archived_at: string | null; id: string; object_key: string; size: number; index_start: number }>();
  if (!row) return { state: 'none' };
  if (row.archived_at) return { state: 'archived' };
  const url = (await siteStore(env).links([row.object_key], LINK_SECONDS)).get(row.object_key);
  if (!url) return { state: 'none' };
  return { state: 'live', id: row.id, url, size: row.size, indexStart: row.index_start };
}

/** Deletes uploads with their files, the files first: their list goes with the rows. */
export async function dropUploads(env: Env, where: string, values: string[]): Promise<void> {
  const { results } = await env.DB.prepare(`SELECT id, object_key FROM site_uploads WHERE ${where} LIMIT 200`)
    .bind(...values)
    .all<{ id: string; object_key: string }>();
  if (results.length === 0) return;
  await siteStore(env).delete(results.map((r) => r.object_key));
  await env.DB.prepare(`DELETE FROM site_uploads WHERE id IN (${results.map(() => '?').join(',')})`)
    .bind(...results.map((r) => r.id))
    .run();
}

/** Daily job: uploads that never finished, and old versions that could not be deleted at once. */
export async function dropStaleUploads(env: Env, dayAgo: string): Promise<void> {
  await dropUploads(
    env,
    `created_at < ? AND (ready_at IS NULL OR EXISTS (
       SELECT 1 FROM site_uploads newer WHERE newer.project_id = site_uploads.project_id AND newer.ready_at > site_uploads.ready_at))`,
    [dayAgo],
  );
  await dropLostFiles(env, dayAgo);
}

/** A link to send a file to works for two hours, also after its upload was dropped. What came that way belongs to nothing. */
async function dropLostFiles(env: Env, dayAgo: string): Promise<void> {
  if (!env.SUPABASE_URL) return; // the list of files is a table only there
  const { results } = await env.DB.prepare(
    `SELECT name FROM storage.objects o WHERE bucket_id = 'sites' AND created_at < ?::timestamptz
        AND NOT EXISTS (SELECT 1 FROM site_uploads u WHERE u.object_key = o.name) LIMIT 200`,
  )
    .bind(dayAgo)
    .all<{ name: string }>();
  if (results.length > 0) await siteStore(env).delete(results.map((r) => r.name));
}
