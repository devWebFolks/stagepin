import { BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';
import { AccessLost, VideoRefusal, type NewFile, type VideoAccount, type VideoStore } from './video-store';

/**
 * The team's own Google Drive, where recordings are kept. Uses the same Google app as "Continue
 * with Google" and asks for `drive.file` only: we see the files we have made and nothing else in
 * the Drive. Google returns the browser to the dashboard (/drive/callback), which holds the session.
 */

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const TIMEOUT_MS = 15_000;
const FOLDER = 'application/vnd.google-apps.folder';
/** Marks our folder, so that it is found after someone renames or moves it. Only our app sees the mark. */
const FOLDER_MARK = { key: 'use', value: 'recordings' };
/** The id Google gives to "Anyone with the link". */
const ANYONE = 'anyoneWithLink';
/** Drive tells the size of a picture once it has looked at the video. If it never does, the video is shown anyway. */
const LOOK_WITHIN_MS = 10 * 60 * 1000;

/** Where Google answers. In tests all of it is one fake. */
const at = (env: Env, live: string, path: string) => (env.DRIVE_FAKE_URL ?? live) + path;
const redirectUri = (env: Env) => `${env.DASHBOARD_URL.replace(/\/$/, '')}/drive/callback`;
const player = (env: Env, id: string) => at(env, 'https://drive.google.com', `/file/d/${id}/preview`);

// ---- access ----

type Tokens = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };

async function askTokens(env: Env, grant: Record<string, string>): Promise<{ status: number; data: Tokens }> {
  const res = await fetch(at(env, 'https://oauth2.googleapis.com', '/token'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, ...grant }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Tokens };
}

/** Access works for an hour; what we keep is the token that gets a new one. Kept while this server runs. */
const access = new Map<string, { token: string; until: number }>();

function keepAccess(refresh: string, { access_token: token, expires_in = 0 }: Tokens): string {
  if (!token) throw new Error('Google returned no token');
  access.set(refresh, { token, until: Date.now() + (expires_in - 120) * 1000 });
  return token;
}

async function accessFor(env: Env, refresh: string): Promise<string> {
  const known = access.get(refresh);
  if (known && known.until > Date.now()) return known.token;
  const { status, data } = await askTokens(env, { grant_type: 'refresh_token', refresh_token: refresh });
  if (data.error === 'invalid_grant') throw new AccessLost('Google Drive is no longer connected');
  if (status !== 200) throw new Error(`Google gave no access: ${status} ${data.error ?? ''}`);
  return keepAccess(refresh, data);
}

// ---- the API ----

type Answer = { status: number; data: Record<string, unknown>; reason: string; headers: Headers };

async function call(env: Env, refresh: string, method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Answer> {
  const res = await fetch(at(env, 'https://www.googleapis.com', path), {
    method,
    headers: { Authorization: `Bearer ${await accessFor(env, refresh)}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json; charset=UTF-8' }), ...extra },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = (data.error as { errors?: { reason?: string }[] } | undefined)?.errors?.[0]?.reason ?? '';
  // The access we remembered was taken back meanwhile: the next question finds out for good.
  if (res.status === 401) access.delete(refresh);
  return { status: res.status, data, reason, headers: res.headers };
}

function failed(what: string, { status, reason, data }: Answer): Error {
  if (reason === 'storageQuotaExceeded') return new VideoRefusal('The Google Drive for recordings is full');
  return new Error(`Drive: ${what}: ${status} ${reason} ${(data.error as { message?: string } | undefined)?.message ?? ''}`);
}

/** Our folder. Made again when someone has deleted it. Not shared itself: only single videos are. */
async function folderId(env: Env, refresh: string): Promise<string> {
  const { key, value } = FOLDER_MARK;
  const q = `mimeType = '${FOLDER}' and trashed = false and appProperties has { key='${key}' and value='${value}' }`;
  const found = await call(env, refresh, 'GET', `/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id)', pageSize: '1' })}`);
  if (found.status !== 200) throw failed('no list of folders', found);
  const known = (found.data.files as { id: string }[] | undefined)?.[0]?.id;
  if (known) return known;
  const made = await call(env, refresh, 'POST', '/drive/v3/files?fields=id', { name: `${BRAND.name} recordings`, mimeType: FOLDER, appProperties: { [key]: value } });
  if (made.status !== 200) throw failed('no folder', made);
  return made.data.id as string;
}

/** Lets anyone with the link watch it, as reviewers have no account here. False when the account's admin does not allow that. */
async function share(env: Env, refresh: string, id: string): Promise<boolean> {
  const answer = await call(env, refresh, 'POST', `/drive/v3/files/${id}/permissions?fields=id`, { type: 'anyone', role: 'reader', allowFileDiscovery: false });
  if (answer.status === 200) return true;
  if (answer.status === 403 && !/ratelimit/i.test(answer.reason)) return false;
  throw failed('not shared', answer);
}

async function remove(env: Env, refresh: string, id: string): Promise<void> {
  const answer = await call(env, refresh, 'DELETE', `/drive/v3/files/${id}`);
  // Someone may have deleted it in Drive already.
  if (answer.status !== 404 && (answer.status < 200 || answer.status > 299)) throw failed('not deleted', answer);
}

async function revoke(env: Env, refresh: string): Promise<void> {
  access.delete(refresh);
  await fetch(at(env, 'https://oauth2.googleapis.com', '/revoke'), {
    method: 'POST',
    body: new URLSearchParams({ token: refresh }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error) => console.error('[drive] revoke failed', error));
}

export const drive: VideoStore = {
  name: 'Google Drive',
  via: 'put',
  enabled: (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),

  authorizeUrl(env, state) {
    const url = new URL(at(env, 'https://accounts.google.com', '/o/oauth2/v2/auth'));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', env.GOOGLE_CLIENT_ID!);
    url.searchParams.set('redirect_uri', redirectUri(env));
    url.searchParams.set('scope', SCOPE);
    // Access that lasts after people close the page. Google gives it only together with its consent screen.
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent select_account');
    url.searchParams.set('state', state);
    return url.toString();
  },

  async exchange(env, code): Promise<VideoAccount> {
    const { status, data } = await askTokens(env, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(env) });
    const { refresh_token: refresh } = data;
    if (status !== 200 || !refresh) throw new Error(`Google refused the code: ${status} ${data.error ?? 'no lasting access'}`);
    keepAccess(refresh, data);
    if (!(data.scope ?? '').split(' ').includes(SCOPE)) {
      await revoke(env, refresh);
      throw new VideoRefusal('Google Drive was not allowed. Connect again and tick the box about Google Drive files.');
    }
    const about = await call(env, refresh, 'GET', '/drive/v3/about?fields=user(emailAddress,permissionId)');
    const user = about.data.user as { emailAddress?: string; permissionId?: string } | undefined;
    if (!user?.permissionId) throw failed('no account', about);
    return { token: refresh, uri: `drive:${user.permissionId}`, name: user.emailAddress ?? 'Google Drive' };
  },

  async check(env, refresh) {
    try {
      const made = await call(env, refresh, 'POST', '/drive/v3/files?fields=id', { name: 'Connection test', parents: [await folderId(env, refresh)] });
      if (made.status !== 200) throw failed('no file', made);
      const id = made.data.id as string;
      const shared = await share(env, refresh, id).finally(() => remove(env, refresh, id));
      if (!shared) throw new VideoRefusal('This Google account cannot share files by link, so reviewers could not watch recordings. Connect another account.');
    } catch (error) {
      // Not an account we keep: give its access back.
      await revoke(env, refresh);
      throw error;
    }
  },

  async create(env, refresh, { name, size, type, origin }: NewFile) {
    const [ids, folder] = await Promise.all([call(env, refresh, 'GET', '/drive/v3/files/generateIds?count=1&space=drive'), folderId(env, refresh)]);
    const id = (ids.data.ids as string[] | undefined)?.[0];
    if (!id) throw failed('no id', ids);
    const extension = type === 'video/mp4' ? 'mp4' : 'webm';
    const place = await call(
      env,
      refresh,
      'POST',
      '/upload/drive/v3/files?uploadType=resumable&fields=id',
      { id, name: `${name}.${extension}`, mimeType: type, parents: [folder] },
      // Google lets only the page named here send the file from a browser.
      { 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(size), Origin: origin },
    );
    const uploadUrl = place.headers.get('Location');
    if (place.status !== 200 || !uploadUrl) throw failed('no place for a video', place);
    return { uri: id, uploadUrl };
  },

  async state(env, refresh, id, createdAt) {
    const answer = await call(env, refresh, 'GET', `/drive/v3/files/${id}?fields=trashed,permissionIds,videoMediaMetadata(width)`);
    if (answer.status === 404 || answer.data.trashed === true) return { state: 'failed', player: null };
    if (answer.status !== 200) throw failed('no answer about a video', answer);
    const shared = (answer.data.permissionIds as string[] | undefined)?.includes(ANYONE) || (await share(env, refresh, id));
    if (!shared) return { state: 'failed', player: null };
    const looked = answer.data.videoMediaMetadata !== undefined || Date.parse(createdAt) < Date.now() - LOOK_WITHIN_MS;
    return looked ? { state: 'ready', player: player(env, id) } : { state: 'processing', player: null };
  },

  remove,
  revoke,
};
