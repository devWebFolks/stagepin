import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const API_PORT = 8788;
export const BASE = `http://localhost:${API_PORT}`;
export const DASHBOARD = 'http://localhost:5173';
export const STAGING = 'http://localhost:5174';
export const MAIL_LOG = resolve(import.meta.dirname, `../.test/mail-${API_PORT}.log`);
export const CRON_SECRET = 'test-cron-secret';

export type Res = { status: number; body: any; headers: Headers };

export async function call(
  method: string,
  path: string,
  // `cookie` is the dashboard session token (sent as a bearer token since the move off cookies).
  opts: { origin?: string; cookie?: string; token?: string; body?: unknown; ip?: string } = {},
): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.ip) headers['CF-Connecting-IP'] = opts.ip;
  if (opts.origin) headers.Origin = opts.origin;
  if (opts.cookie) headers.Authorization = `Bearer ${opts.cookie}`;
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}/v1${path}`, {
    method,
    headers,
    body: opts.body === undefined ? null : JSON.stringify(opts.body),
    redirect: 'manual',
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body, headers: res.headers };
}

export const dash = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
  call(method, path, { origin: DASHBOARD, ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { body }) });

export const widget = (method: string, path: string, token: string | undefined, body?: unknown, origin = STAGING) =>
  call(method, path, { origin, ...(token ? { token } : {}), ...(body === undefined ? {} : { body }) });

function mailLines(email: string): string[] {
  return readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`to=${email} `));
}

/** An address of their own for everyone who signs in, so that the test files do not use up one limit together. */
function ipOf(email: string): string {
  const n = [...email].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 65_536, 7);
  return `198.19.${n >> 8}.${n & 255}`;
}

/** Requests a magic link and returns the URL from the dev mail log. */
/** `ip` lets a test choose the address, for the tests of the per-IP limit. */
export async function requestMagicLink(email: string, next?: string, ip?: string): Promise<string> {
  const before = mailLines(email).length;
  const res = await call('POST', '/auth/magic-link', { origin: DASHBOARD, body: next ? { email, next } : { email }, ip: ip ?? ipOf(email) });
  if (res.status !== 200) throw new Error(`magic-link ${res.status}`);
  for (let i = 0; i < 40; i++) {
    const lines = mailLines(email);
    const link = lines.length > before ? lines.at(-1)?.match(/link=(\S+)/)?.[1] : undefined;
    if (link) return link;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no magic link for ${email}`);
}

/** Requests a sign-in email and returns the six-digit code from the dev mail log. */
export async function requestLoginCode(email: string, ip: string): Promise<string> {
  const before = mailLines(email).length;
  const res = await call('POST', '/auth/magic-link', { origin: DASHBOARD, body: { email }, ip });
  if (res.status !== 200) throw new Error(`magic-link ${res.status}`);
  for (let i = 0; i < 40; i++) {
    const lines = mailLines(email);
    const code = lines.length > before ? lines.at(-1)?.match(/code=(\d{6})/)?.[1] : undefined;
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no code for ${email}`);
}

/** The token in an emailed sign-in link. */
export const linkToken = (link: string) => new URL(link).searchParams.get('token')!;

/** Latest code sent to a guest whose email is already in use. */
export async function guestCode(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const code = mailLines(email).filter((l) => l.includes('[mail] guest ')).at(-1)?.match(/code=(\d{6})/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no guest code for ${email}`);
}

/** Reads the session token from the dashboard redirect fragment. */
export function sessionFromLocation(location: string | null): { session: string; next: string } | null {
  if (!location) return null;
  const fragment = new URLSearchParams(new URL(location).hash.slice(1));
  const session = fragment.get('session');
  return session ? { session, next: fragment.get('next') ?? '/' } : null;
}

/** Signs in through the magic link and returns the dashboard session token. */
export async function signIn(email: string, ip?: string): Promise<string> {
  const link = await requestMagicLink(email, undefined, ip);
  const res = await call('POST', '/auth/verify', { origin: DASHBOARD, body: { token: linkToken(link) } });
  if (res.status !== 200) throw new Error('no session token');
  return res.body.session;
}

export const anchor = {
  selector: '#cta',
  tag: 'button',
  text: 'Go',
  attrs: {},
  offset: { x: 0.5, y: 0.5 },
  fallback: { pageX: 1, pageY: 1, docWidth: 100, docHeight: 100 },
};

export const context = {
  viewport: { w: 390, h: 844 },
  screen: { w: 390, h: 844 },
  dpr: 3,
  scroll: { x: 0, y: 120 },
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  browser: { name: 'Safari', version: '18.2' },
  os: { name: 'iOS', version: '18.2' },
  deviceType: 'mobile',
  deviceModel: 'iPhone',
  touch: true,
  language: 'en-US',
  breakpoint: 'mobile-portrait',
};

/** 1×1 transparent PNG. */
export const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
  (ch) => ch.charCodeAt(0),
);

export async function upload(projectKey: string, token: string, bytes: Uint8Array, type = 'image/png', origin = STAGING, ext = '') {
  const res = await fetch(`${BASE}/v1/uploads?projectKey=${projectKey}${ext && `&ext=${ext}`}`, {
    method: 'POST',
    headers: { Origin: origin, Authorization: `Bearer ${token}`, 'Content-Type': type },
    body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
  });
  return { status: res.status, body: (await res.json()) as any };
}

export const AGENT_REDIRECT = 'http://localhost:4312/callback';
export const AGENT_VERIFIER = 'v'.repeat(43);

/** What an agent asks for, once registered. */
export async function agentRequest(projectId: string, name = 'Test agent', redirectUris = [AGENT_REDIRECT]) {
  const res = await call('POST', `/mcp/${projectId}/register`, { body: { client_name: name, redirect_uris: redirectUris } });
  return {
    clientId: res.body.client_id as string,
    redirectUri: AGENT_REDIRECT,
    codeChallenge: createHash('sha256').update(AGENT_VERIFIER).digest('base64url'),
    state: 'their state',
    resource: `${BASE}/v1/mcp/${projectId}`,
  };
}

/** Trades a code for a token, as the agent does. */
export async function agentToken(projectId: string, form: Record<string, string>): Promise<Res> {
  const res = await fetch(`${BASE}/v1/mcp/${projectId}/token`, { method: 'POST', body: new URLSearchParams(form) });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

/** An agent this person lets in: registered, allowed, with its token. */
export async function connectAgent(projectId: string, session: string, name?: string): Promise<string> {
  const request = await agentRequest(projectId, name);
  const allowed = await dash('POST', `/projects/${projectId}/agents/allow`, session, request);
  if (allowed.status !== 200) throw new Error(`allow ${allowed.status}`);
  const code = new URL(allowed.body.url).searchParams.get('code')!;
  const res = await agentToken(projectId, {
    grant_type: 'authorization_code', code, client_id: request.clientId, redirect_uri: request.redirectUri, code_verifier: AGENT_VERIFIER,
  });
  return res.body.access_token;
}
