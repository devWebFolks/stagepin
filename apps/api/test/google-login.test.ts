import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE, dash, DASHBOARD, sessionFromLocation, signIn } from './helpers';

// "Continue with Google" against a fake Google on port 8799 (see scripts/e2e-serve.mjs).
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const FAKE_GOOGLE = 'http://localhost:8799';

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** An unsigned JWT; the API trusts the token endpoint's TLS, not a signature. */
const idToken = (claims: Record<string, unknown>) => `${b64url({ alg: 'RS256' })}.${b64url(claims)}.sig`;

// What the fake token endpoint returns for each code.
const codes = new Map<string, Record<string, unknown> | 'error'>();
let server: Server;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const form = new URLSearchParams(body);
      const claims = codes.get(form.get('code') ?? '');
      const okClient = form.get('client_id') === CLIENT_ID && form.get('client_secret') === 'test-google-secret';
      if (req.url !== '/token' || !claims || claims === 'error' || !okClient) {
        res.writeHead(400).end('{"error":"invalid_grant"}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id_token: idToken(claims) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(8799, resolve));
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const claimsFor = (email: string, extra: Record<string, unknown> = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  sub: `google-${email}`,
  email,
  email_verified: true,
  exp: Math.floor(Date.now() / 1000) + 600,
  ...extra,
});

/** Starts the flow like the dashboard does and returns the state and nonce cookie. */
async function start(next?: string) {
  const res = await fetch(`${BASE}/v1/auth/google${next ? `?next=${encodeURIComponent(next)}` : ''}`, { redirect: 'manual' });
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get('location')!);
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  return { location, cookie, state: location.searchParams.get('state')! };
}

/** Google redirecting the browser back to the API. */
const callback = (query: Record<string, string>, cookie?: string) =>
  fetch(`${BASE}/v1/auth/google/callback?${new URLSearchParams(query)}`, {
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
  });

describe('Google sign-in', () => {
  it('lists the enabled providers', async () => {
    const res = await dash('GET', '/auth/providers', undefined);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ google: true, password: true });
  });

  it('redirects to Google with the client, callback and a state', async () => {
    const { location, cookie, state } = await start();
    expect(location.origin + location.pathname).toBe(`${FAKE_GOOGLE}/auth`);
    expect(location.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(location.searchParams.get('redirect_uri')).toBe(`${BASE}/v1/auth/google/callback`);
    expect(location.searchParams.get('scope')).toBe('openid email');
    expect(state.split('.')).toHaveLength(3);
    expect(cookie).toMatch(/^sp_google_nonce=.+/);
  });

  it('signs up a new user and opens a session, keeping next', async () => {
    const { cookie, state } = await start('/projects');
    codes.set('code-new', claimsFor('New.Person@Gmail.com'));
    const res = await callback({ code: 'code-new', state }, cookie);
    expect(res.status).toBe(302);
    const found = sessionFromLocation(res.headers.get('location'));
    expect(res.headers.get('location')!.startsWith(`${DASHBOARD}/auth/callback#`)).toBe(true);
    expect(found?.next).toBe('/projects');
    const me = await dash('GET', '/auth/me', found!.session);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('new.person@gmail.com');
  });

  it('signs an existing email user into the same workspace', async () => {
    const viaLink = await signIn('both@example.com', '203.0.113.83'); // own address, away from the shared per-IP limit
    const { cookie, state } = await start();
    codes.set('code-existing', claimsFor('both@example.com'));
    const res = await callback({ code: 'code-existing', state }, cookie);
    const session = sessionFromLocation(res.headers.get('location'))!.session;
    const a = await dash('GET', '/auth/me', viaLink);
    const b = await dash('GET', '/auth/me', session);
    expect(b.body.workspace.id).toBe(a.body.workspace.id);
  });

  const failsTo = async (res: Response) => {
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${DASHBOARD}/sign-in?error=google_failed`);
  };

  it('refuses a callback without the matching nonce cookie (login CSRF)', async () => {
    const { state } = await start();
    const other = await start();
    codes.set('code-csrf', claimsFor('victim@example.com'));
    await failsTo(await callback({ code: 'code-csrf', state }));
    await failsTo(await callback({ code: 'code-csrf', state }, other.cookie));
  });

  it('refuses a forged state', async () => {
    const { cookie } = await start();
    codes.set('code-forged', claimsFor('forged@example.com'));
    await failsTo(await callback({ code: 'code-forged', state: 'a.b.c' }, cookie));
  });

  it('refuses unverified emails, other audiences and other issuers', async () => {
    for (const [code, extra] of [
      ['code-unverified', { email_verified: false }],
      ['code-aud', { aud: 'someone-else' }],
      ['code-iss', { iss: 'https://evil.example' }],
      ['code-expired', { exp: 1 }],
    ] as const) {
      const { cookie, state } = await start();
      codes.set(code, claimsFor(`${code}@example.com`, extra));
      await failsTo(await callback({ code, state }, cookie));
    }
  });

  it('fails cleanly when Google rejects the code', async () => {
    const { cookie, state } = await start();
    codes.set('code-bad', 'error');
    await failsTo(await callback({ code: 'code-bad', state }, cookie));
  });

  it('sends a cancelled sign-in back to the sign-in page', async () => {
    const res = await callback({ error: 'access_denied' });
    expect(res.headers.get('location')).toBe(`${DASHBOARD}/sign-in`);
  });
});
