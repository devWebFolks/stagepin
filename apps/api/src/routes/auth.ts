import { Hono } from 'hono';
import {
  LoginCodeSchema,
  MagicLinkRequestSchema,
  NextPathSchema,
  PasswordLoginSchema,
  UpdateProfileSchema,
  type MeResponse,
  type PasswordLoginResponse,
} from '@stagepin/shared/schemas';
import { loadProfile, memberName } from '../profile';
import { bearerToken, requireSession, SESSION_TTL_MS } from '../auth';
import { isoIn, nowIso, passwordMatches, randomToken, sha256Hex } from '../crypto';
import type { AppEnv, Env } from '../env';
import { ApiFailure } from '../errors';
import { clientIp, joinUrl, parse, readJson } from '../http';
import { sendMagicLink } from '../mail';

const LOGIN_TOKEN_TTL_MS = 15 * 60 * 1000;
const PER_EMAIL_PER_HOUR = 5;
const PER_IP_PER_HOUR = 20;
/** Wrong tries one emailed code allows. With 5 codes an hour, guessing stays out of reach. */
const CODE_ATTEMPTS = 5;

/** Six digits, every value equally likely. */
function loginCode(): string {
  const limit = 4_294_000_000; // a multiple of 1e6 below 2^32, so there is no bias
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n! < limit) return String(n! % 1_000_000).padStart(6, '0');
  }
}
const codeHash = (email: string, code: string) => sha256Hex(`${email}:${code}`);

export const authRoutes = new Hono<AppEnv>();

/**
 * Finds the user for a verified email (magic link, test password or Google) (creating user, workspace and owner membership on the
 * first sign-in) and opens a dashboard session. Returns the opaque session token.
 */
export async function openSession(env: Env, email: string): Promise<string> {
  let user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>();
  if (!user) {
    const userId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const local = email.split('@')[0] ?? 'My';
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email) VALUES (?, ?)').bind(userId, email),
      env.DB.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').bind(workspaceId, `${local}'s workspace`),
      env.DB.prepare('INSERT INTO workspace_members (id, workspace_id, user_id, role) VALUES (?, ?, ?, ?)').bind(
        crypto.randomUUID(),
        workspaceId,
        userId,
        'owner',
      ),
    ]);
    user = { id: userId };
  }

  const sessionToken = randomToken();
  await env.DB.prepare('INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
    .bind(crypto.randomUUID(), user.id, await sha256Hex(sessionToken), isoIn(SESSION_TTL_MS))
    .run();
  return sessionToken;
}

authRoutes.post('/auth/magic-link', async (c) => {
  const input = parse(MagicLinkRequestSchema, await readJson(c));
  const email = input.email.toLowerCase();
  const ip = clientIp(c);
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  const counts = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM login_tokens WHERE email = ?1 AND created_at > ?3) AS by_email,
       (SELECT COUNT(*) FROM login_tokens WHERE request_ip = ?2 AND created_at > ?3) AS by_ip`,
  )
    .bind(email, ip, hourAgo)
    .first<{ by_email: number; by_ip: number }>();
  if ((counts?.by_email ?? 0) >= PER_EMAIL_PER_HOUR || (counts?.by_ip ?? 0) >= PER_IP_PER_HOUR) {
    throw new ApiFailure('rate_limited', 'Too many codes requested. Try again in an hour.');
  }

  const token = randomToken();
  const code = loginCode();
  await c.env.DB.prepare(
    'INSERT INTO login_tokens (id, email, token_hash, code_hash, expires_at, request_ip) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(crypto.randomUUID(), email, await sha256Hex(token), await codeHash(email, code), isoIn(LOGIN_TOKEN_TTL_MS), ip)
    .run();

  const link = new URL(joinUrl(c.env.API_URL, '/v1/auth/verify'));
  link.searchParams.set('token', token);
  if (input.next) link.searchParams.set('next', input.next);
  await sendMagicLink(c.env, email, link.toString(), code);
  // Same answer whether or not the email is known.
  return c.json({ ok: true });
});

/**
 * The six-digit code from the same email: for when the email is read on another device.
 * Any of the email's live codes works and is then used up, like its link. A wrong code
 * counts against every live code of that email.
 */
authRoutes.post('/auth/code', async (c) => {
  const input = parse(LoginCodeSchema, await readJson(c));
  const email = input.email.toLowerCase();
  const now = nowIso();
  const login = await c.env.DB.prepare(
    `UPDATE login_tokens SET used_at = ?1
      WHERE id = (
        SELECT id FROM login_tokens
         WHERE email = ?2 AND code_hash = ?3 AND used_at IS NULL AND expires_at > ?1 AND code_attempts < ?4
         ORDER BY created_at DESC LIMIT 1)
        AND used_at IS NULL
      RETURNING email`,
  )
    .bind(now, email, await codeHash(email, input.code), CODE_ATTEMPTS)
    .first<{ email: string }>();
  if (!login) {
    await c.env.DB.prepare(
      'UPDATE login_tokens SET code_attempts = code_attempts + 1 WHERE email = ?1 AND used_at IS NULL AND expires_at > ?2',
    )
      .bind(email, now)
      .run();
    throw new ApiFailure('unauthorized', 'That code is wrong or has expired');
  }
  return c.json<PasswordLoginResponse>({ session: await openSession(c.env, login.email) });
});

authRoutes.get('/auth/verify', async (c) => {
  const dashboard = c.env.DASHBOARD_URL.replace(/\/$/, '');
  const fail = () => c.redirect(`${dashboard}/sign-in?error=link_invalid`, 302);
  const token = c.req.query('token');
  if (!token) return fail();
  const nextParsed = NextPathSchema.safeParse(c.req.query('next'));
  const next = nextParsed.success ? nextParsed.data : '/';

  // Single use: the UPDATE only succeeds once.
  const login = await c.env.DB.prepare(
    `UPDATE login_tokens SET used_at = ?1
      WHERE token_hash = ?2 AND used_at IS NULL AND expires_at > ?1
      RETURNING email`,
  )
    .bind(nowIso(), await sha256Hex(token))
    .first<{ email: string }>();
  if (!login) return fail();

  const sessionToken = await openSession(c.env, login.email);
  // The token travels in the fragment, which browsers never send to a server. The
  // dashboard stores it and removes it from the address bar.
  const fragment = new URLSearchParams({ session: sessionToken, next });
  return c.redirect(`${dashboard}/auth/callback#${fragment.toString()}`, 302);
});

/**
 * Shared test login: one email + password from Supabase secrets, so the team can sign in
 * while sign-in mail only reaches one address. Off unless both secrets are set. Failed
 * attempts are logged in login_tokens (already used, never valid) and share the per-IP
 * limit with magic-link requests.
 */
authRoutes.post('/auth/password', async (c) => {
  const expectedEmail = c.env.TEST_LOGIN_EMAIL?.trim().toLowerCase();
  const expectedPassword = c.env.TEST_LOGIN_PASSWORD;
  if (!expectedEmail || !expectedPassword) throw new ApiFailure('forbidden', 'Password sign-in is off');

  const input = parse(PasswordLoginSchema, await readJson(c));
  const email = input.email.toLowerCase();
  const ip = clientIp(c);
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  const counts = await c.env.DB.prepare('SELECT COUNT(*) AS by_ip FROM login_tokens WHERE request_ip = ?1 AND created_at > ?2')
    .bind(ip, hourAgo)
    .first<{ by_ip: number }>();
  if ((counts?.by_ip ?? 0) >= PER_IP_PER_HOUR) {
    throw new ApiFailure('rate_limited', 'Too many sign-in attempts. Try again in an hour.');
  }

  // Check the password even for a wrong email, so both fail in the same time.
  const passwordOk = await passwordMatches(input.password, expectedPassword);
  if (email !== expectedEmail || !passwordOk) {
    const now = nowIso();
    await c.env.DB.prepare(
      'INSERT INTO login_tokens (id, email, token_hash, expires_at, used_at, request_ip) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(crypto.randomUUID(), `password:${email}`, await sha256Hex(randomToken()), now, now, ip)
      .run();
    throw new ApiFailure('unauthorized', 'Wrong email or password');
  }

  return c.json<PasswordLoginResponse>({ session: await openSession(c.env, email) });
});

authRoutes.post('/auth/logout', async (c) => {
  const token = bearerToken(c.req.header('Authorization'));
  if (token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  }
  return c.json({ ok: true });
});

authRoutes.get('/auth/me', async (c) => {
  const session = await requireSession(c.env, c.req.header('Authorization'));
  const ws = await c.env.DB.prepare('SELECT id, name FROM workspaces WHERE id = ?')
    .bind(session.workspaceId)
    .first<{ id: string; name: string }>();
  if (!ws) throw new ApiFailure('unauthorized', 'Workspace missing');
  const profile = await loadProfile(c.env, session.userId);
  if (!profile) throw new ApiFailure('unauthorized', 'Unknown user');
  return c.json<MeResponse>({ user: profile, workspace: ws });
});

// Profile: display name and avatar. The name also replaces the author name on the
// member's earlier comments, so the team sees one name everywhere.
authRoutes.patch('/auth/me', async (c) => {
  const session = await requireSession(c.env, c.req.header('Authorization'));
  const input = parse(UpdateProfileSchema, await readJson(c));
  if (input.displayName !== undefined) {
    await c.env.DB.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(input.displayName, session.userId).run();
    await c.env.DB.prepare('UPDATE comments SET author_name = ? WHERE author_user_id = ?')
      .bind(memberName(session.email, input.displayName), session.userId)
      .run();
  }
  if (input.avatar !== undefined) {
    await c.env.DB.prepare('UPDATE users SET avatar = ?, avatar_updated_at = ? WHERE id = ?')
      .bind(input.avatar, input.avatar === null ? null : nowIso(), session.userId)
      .run();
  }
  const ws = await c.env.DB.prepare('SELECT id, name FROM workspaces WHERE id = ?')
    .bind(session.workspaceId)
    .first<{ id: string; name: string }>();
  const profile = await loadProfile(c.env, session.userId);
  if (!ws || !profile) throw new ApiFailure('unauthorized', 'Unknown user');
  return c.json<MeResponse>({ user: profile, workspace: ws });
});
