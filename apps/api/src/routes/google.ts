import { Hono } from 'hono';
import { NextPathSchema, type AuthProvidersResponse } from '@stagepin/shared/schemas';
import { randomToken, sha256Hex, signJwt, verifyJwt } from '../crypto';
import type { AppEnv, Env } from '../env';
import { joinUrl } from '../http';
import { openSession } from './auth';

/**
 * "Continue with Google" (OAuth 2.0 authorization code flow, OpenID Connect).
 *
 * 1. GET /auth/google?next=/x: the dashboard navigates here. We set a short-lived
 *    HttpOnly cookie with a random nonce and redirect to Google with a signed `state`
 *    that carries the same nonce (hashed) and the `next` path.
 * 2. GET /auth/google/callback?code&state: Google sends the browser back. The state must
 *    be valid and match the cookie, so a stranger cannot log someone into their account
 *    (login CSRF). We swap the code for an ID token server-to-server and open a session
 *    for the verified email, creating the account on first use (that is the sign-up).
 *
 * Off unless GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.
 */

const DEFAULT_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const STATE_TTL_S = 10 * 60;
const NONCE_COOKIE = 'sp_google_nonce';

export const googleRoutes = new Hono<AppEnv>();

export function googleEnabled(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

function callbackUrl(env: Env): string {
  return joinUrl(env.API_URL, '/v1/auth/google/callback');
}

function dashboardUrl(env: Env, path: string): string {
  return `${env.DASHBOARD_URL.replace(/\/$/, '')}${path}`;
}

/** Cookie attributes. Secure only over HTTPS, so local development on http still works. */
function cookieAttrs(env: Env, maxAge: number): string {
  const secure = env.API_URL.startsWith('https://') ? '; Secure' : '';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function readCookie(header: string | undefined, name: string): string | null {
  for (const part of header?.split(';') ?? []) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=') || null;
  }
  return null;
}

/** Decodes the payload of a JWT without checking its signature (see the callback for why). */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const body = token.split('.')[1];
  if (!body) return null;
  try {
    const b64 = body.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as Record<string, unknown>;
  } catch {
    return null;
  }
}

googleRoutes.get('/auth/providers', (c) =>
  c.json<AuthProvidersResponse>({
    google: googleEnabled(c.env),
    password: Boolean(c.env.TEST_LOGIN_EMAIL && c.env.TEST_LOGIN_PASSWORD),
  }),
);

googleRoutes.get('/auth/google', async (c) => {
  if (!googleEnabled(c.env)) return c.redirect(dashboardUrl(c.env, '/sign-in?error=google_off'), 302);
  const nextParsed = NextPathSchema.safeParse(c.req.query('next'));
  const next = nextParsed.success ? nextParsed.data : '/';

  const nonce = randomToken();
  const now = Math.floor(Date.now() / 1000);
  const state = await signJwt(
    { kind: 'google_state', nh: await sha256Hex(nonce), next, iat: now, exp: now + STATE_TTL_S },
    c.env.JWT_SECRET,
  );

  const url = new URL(c.env.GOOGLE_AUTH_URL ?? DEFAULT_AUTH_URL);
  url.searchParams.set('client_id', c.env.GOOGLE_CLIENT_ID!);
  url.searchParams.set('redirect_uri', callbackUrl(c.env));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email');
  url.searchParams.set('state', state);
  // Lets the user pick an account instead of silently reusing the last one.
  url.searchParams.set('prompt', 'select_account');

  c.header('Set-Cookie', `${NONCE_COOKIE}=${nonce}; ${cookieAttrs(c.env, STATE_TTL_S)}`);
  c.header('Cache-Control', 'no-store');
  return c.redirect(url.toString(), 302);
});

googleRoutes.get('/auth/google/callback', async (c) => {
  // Always clear the one-time nonce cookie.
  c.header('Set-Cookie', `${NONCE_COOKIE}=; ${cookieAttrs(c.env, 0)}`);
  c.header('Cache-Control', 'no-store');
  const fail = (reason: string) => {
    console.log(`[google] sign-in failed: ${reason}`);
    return c.redirect(dashboardUrl(c.env, '/sign-in?error=google_failed'), 302);
  };
  if (!googleEnabled(c.env)) return fail('off');

  // The user pressed Cancel on Google's screen.
  if (c.req.query('error')) return c.redirect(dashboardUrl(c.env, '/sign-in'), 302);

  const code = c.req.query('code');
  const stateToken = c.req.query('state');
  if (!code || !stateToken) return fail('missing code or state');

  const state = await verifyJwt(stateToken, c.env.JWT_SECRET);
  const nonce = readCookie(c.req.header('Cookie'), NONCE_COOKIE);
  if (!state || state.kind !== 'google_state' || !nonce || state.nh !== (await sha256Hex(nonce))) {
    return fail('bad state');
  }
  const nextParsed = NextPathSchema.safeParse(state.next);
  const next = nextParsed.success ? nextParsed.data : '/';

  // Server-to-server code exchange. The client secret never reaches the browser.
  let idToken: string | undefined;
  try {
    const res = await fetch(c.env.GOOGLE_TOKEN_URL ?? DEFAULT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: c.env.GOOGLE_CLIENT_ID!,
        client_secret: c.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: callbackUrl(c.env),
        grant_type: 'authorization_code',
      }),
    });
    if (!res.ok) return fail(`token endpoint ${res.status}`);
    idToken = ((await res.json()) as { id_token?: string }).id_token;
  } catch (err) {
    return fail(`token request: ${String(err)}`);
  }
  if (!idToken) return fail('no id_token');

  // The ID token came straight from Google's token endpoint over TLS, so per OpenID
  // Connect Core 3.1.3.7 the TLS check stands in for the signature check. We still
  // check who issued it, for whom, that it is fresh, and that the email is verified.
  const claims = decodeJwtPayload(idToken);
  const nowS = Date.now() / 1000;
  if (
    !claims ||
    !GOOGLE_ISSUERS.has(String(claims.iss)) ||
    claims.aud !== c.env.GOOGLE_CLIENT_ID ||
    typeof claims.exp !== 'number' ||
    claims.exp < nowS ||
    typeof claims.email !== 'string' ||
    (claims.email_verified !== true && claims.email_verified !== 'true')
  ) {
    return fail('bad id_token claims');
  }

  const sessionToken = await openSession(c.env, claims.email.toLowerCase());
  const fragment = new URLSearchParams({ session: sessionToken, next });
  return c.redirect(dashboardUrl(c.env, `/auth/callback#${fragment.toString()}`), 302);
});
