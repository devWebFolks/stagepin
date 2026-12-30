import type { Phrase } from '@stagepin/shared/recordings';
import { passwordMatches, signJwt } from './crypto';
import type { Env } from './env';

/**
 * The team's own Vimeo account, where recordings are kept. Connected with OAuth 2.0 through our
 * Vimeo app; like Slack, Vimeo returns the browser to the dashboard (/vimeo/callback), which holds
 * the session. Off unless VIMEO_CLIENT_ID and VIMEO_CLIENT_SECRET are set.
 */

const SCOPES = ['public', 'private', 'upload', 'edit', 'delete'];
const STATE_TTL_S = 10 * 60;
const TIMEOUT_MS = 15_000;
const VERSION = 'application/vnd.vimeo.*+json;version=3.4';

/** What to tell people when Vimeo says no for a reason they can do something about. */
export class VimeoRefusal extends Error {}

export function vimeoEnabled(env: Env): boolean {
  return Boolean(env.VIMEO_CLIENT_ID && env.VIMEO_CLIENT_SECRET);
}

const base = (env: Env) => env.VIMEO_API_URL ?? 'https://api.vimeo.com';
const redirectUri = (env: Env) => `${env.DASHBOARD_URL.replace(/\/$/, '')}/vimeo/callback`;

type State = { projectId: string; userId: string };

/**
 * When it ends and the signature, 54 characters. Who and where are signed but not sent along,
 * since the way back knows them: a whole JWT is over 255 characters, too long for some services.
 */
async function stateUntil(exp: number, { projectId, userId }: State, secret: string): Promise<string> {
  const jwt = await signJwt({ kind: 'vimeo_state', pid: projectId, uid: userId, exp }, secret);
  return `${exp}.${jwt.split('.')[2]}`;
}

/** Vimeo's consent screen, with a signed state that ties the answer to this person and site. */
export async function vimeoAuthorizeUrl(env: Env, who: State): Promise<string> {
  const state = await stateUntil(Math.floor(Date.now() / 1000) + STATE_TTL_S, who, env.JWT_SECRET);
  const url = new URL(`${base(env)}/oauth/authorize`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', env.VIMEO_CLIENT_ID!);
  url.searchParams.set('redirect_uri', redirectUri(env));
  url.searchParams.set('scope', SCOPES.join(' '));
  url.searchParams.set('state', state);
  return url.toString();
}

export async function vimeoStateMatches(env: Env, state: string, who: State): Promise<boolean> {
  const exp = Number(state.split('.')[0]);
  if (!Number.isInteger(exp) || exp * 1000 <= Date.now()) return false;
  return passwordMatches(state, await stateUntil(exp, who, env.JWT_SECRET));
}

export type VimeoAccount = { token: string; uri: string; name: string };

/** Swaps the one-time code for a token, which works until it is revoked. */
export async function exchangeVimeoCode(env: Env, code: string): Promise<VimeoAccount> {
  const res = await fetch(`${base(env)}/oauth/access_token`, {
    method: 'POST',
    headers: {
      Authorization: `basic ${btoa(`${env.VIMEO_CLIENT_ID}:${env.VIMEO_CLIENT_SECRET}`)}`,
      'Content-Type': 'application/json',
      Accept: VERSION,
    },
    body: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(env) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Vimeo refused the code: ${res.status}`);
  const data = (await res.json()) as { access_token?: string; scope?: string; user?: { uri?: string; name?: string } };
  const { access_token: token, user } = data;
  if (!token || !user?.uri) throw new Error('Vimeo returned no token');
  const granted = (data.scope ?? '').split(' ');
  if (!granted.includes('upload')) {
    await revokeVimeo(env, token);
    throw new VimeoRefusal('Vimeo does not let this app upload to the account yet. Ask Vimeo for upload access, then connect again.');
  }
  return { token, uri: user.uri, name: user.name ?? 'Vimeo' };
}

type Answer = { status: number; data: Record<string, unknown> };

async function call(env: Env, token: string, method: string, path: string, body?: unknown): Promise<Answer> {
  const res = await fetch(`${base(env)}${path}`, {
    method,
    headers: { Authorization: `bearer ${token}`, Accept: VERSION, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

/** Our app forgets the account. The videos stay. */
export async function revokeVimeo(env: Env, token: string): Promise<void> {
  await call(env, token, 'DELETE', '/tokens').catch((error) => console.error('[vimeo] revoke failed', error));
}

export type NewVideo = { uri: string; uploadUrl: string };

/**
 * A place for a video of `size` bytes; the browser sends the file straight to `uploadUrl`, which
 * gives no other access to the account. Only people with the link can watch it: an account that
 * cannot do that is refused, as a client's recording must never become public.
 */
export async function createVideo(env: Env, token: string, name: string, size: number): Promise<NewVideo> {
  const { status, data } = await call(env, token, 'POST', '/me/videos?fields=uri,privacy.view,upload.upload_link', {
    upload: { approach: 'tus', size: String(size) },
    name,
    privacy: { view: 'unlisted', embed: 'public', comments: 'nobody', download: false, add: false },
    embed: { title: { name: 'hide', owner: 'hide', portrait: 'hide' }, buttons: { like: false, watchlater: false, share: false, embed: false } },
  });
  const uri = typeof data.uri === 'string' ? data.uri : null;
  const view = (data.privacy as { view?: string } | undefined)?.view;
  const uploadUrl = (data.upload as { upload_link?: string } | undefined)?.upload_link;
  if (uri && view === 'unlisted' && uploadUrl) return { uri, uploadUrl };
  if (uri) await deleteVideo(env, token, uri).catch(() => undefined);
  console.error('[vimeo] no place for a video', status, data.error_code ?? '', data.developer_message ?? data.error ?? '');
  if (uri && view && view !== 'unlisted') throw new VimeoRefusal('This Vimeo account cannot keep videos private, so recordings would be public. Connect an account on another plan.');
  throw new Error(`Vimeo gave no place for the video: ${status}`);
}

/** Tries what a recording needs, before clients find out. Leaves nothing behind. */
export async function tryAccount(env: Env, token: string): Promise<void> {
  try {
    const { uri } = await createVideo(env, token, 'Connection test', 1024);
    await deleteVideo(env, token, uri);
  } catch (error) {
    // Not an account we keep: give its access back.
    await revokeVimeo(env, token);
    throw error;
  }
}

export async function deleteVideo(env: Env, token: string, uri: string): Promise<void> {
  const { status } = await call(env, token, 'DELETE', uri);
  // Someone may have deleted it in Vimeo already, or taken our access away.
  if (status >= 500 || status === 429) throw new Error(`Vimeo did not delete the video: ${status}`);
}

export type VideoState = { state: 'processing' | 'ready' | 'failed'; player: string | null };

export async function videoState(env: Env, token: string, uri: string): Promise<VideoState> {
  const { status, data } = await call(env, token, 'GET', `${uri}?fields=player_embed_url,upload.status,transcode.status`);
  if (status === 404) return { state: 'failed', player: null };
  if (status !== 200) throw new Error(`Vimeo did not answer about a video: ${status}`);
  const upload = (data.upload as { status?: string } | undefined)?.status;
  const transcode = (data.transcode as { status?: string } | undefined)?.status;
  const player = typeof data.player_embed_url === 'string' && /^https?:\/\//.test(data.player_embed_url) ? data.player_embed_url : null;
  if (upload === 'error' || transcode === 'error') return { state: 'failed', player: null };
  return upload === 'complete' && transcode === 'complete' && player ? { state: 'ready', player } : { state: 'processing', player: null };
}

/** The captions Vimeo has made, as a WebVTT file; null while there are none. */
export async function captions(env: Env, token: string, uri: string): Promise<string | null> {
  const { status, data } = await call(env, token, 'GET', `${uri}/texttracks?fields=link,active`);
  if (status !== 200) return null;
  const link = (data.data as { link?: string }[] | undefined)?.find((t) => t.link)?.link;
  if (!link) return null;
  const res = await fetch(link, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  return res.ok ? res.text() : null;
}

/** A still of the video at `at` seconds, kept by Vimeo next to it. Null when it cannot be made. */
export async function still(env: Env, token: string, uri: string, at: number): Promise<string | null> {
  const { data } = await call(env, token, 'POST', `${uri}/pictures?fields=base_link`, { time: at, active: false });
  return typeof data.base_link === 'string' ? data.base_link : null;
}

const seconds = (stamp: string) => stamp.split(':').reduce((sum, part) => sum * 60 + Number(part.replace(',', '.')), 0);
/** Captions are cut to fit two lines; longer than this, a phrase ends without a full stop. */
const PHRASE_SECONDS = 14;

/** What was said, in sentences rather than in lines of captions. */
export function phrasesOf(vtt: string): Phrase[] {
  const phrases: Phrase[] = [];
  let open: Phrase | null = null;
  for (const block of vtt.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const at = lines.findIndex((line) => line.includes('-->'));
    const from = /^\s*([\d:.,]+)\s*-->/.exec(lines[at] ?? '')?.[1];
    if (!from) continue;
    const text = lines.slice(at + 1).join(' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const start = Math.round(seconds(from) * 10) / 10;
    if (open && start - open.at < PHRASE_SECONDS) open.text += ` ${text}`;
    else phrases.push((open = { at: start, text }));
    if (/[.!?…]["»”’)]?$/.test(text)) open = null;
  }
  return phrases;
}
