import { Hono } from 'hono';
import {
  LoginCodeSchema,
  MagicLinkRequestSchema,
  NextPathSchema,
  PasswordLoginSchema,
  UpdateProfileSchema,
  VerifyLinkSchema,
  type MeResponse,
  type PasswordLoginResponse,
} from '@stagepin/shared/schemas';
import { loadProfile, memberName } from '../profile';
import { bearerToken, requireSession, SESSION_TTL_MS } from '../auth';
import { isoIn, nowIso, passwordMatches, randomToken, sha256Hex } from '../crypto';
import { issueCode, PER_IP_PER_HOUR, takeCode } from '../email-codes';
import type { AppEnv, Env } from '../env';
import { ApiFailure } from '../errors';
import { clientIp, joinUrl, parse, readJson } from '../http';
import { sendMagicLink } from '../mail';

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
  const { token, code } = await issueCode(c.env, email, clientIp(c));

  const link = new URL(joinUrl(c.env.API_URL, '/v1/auth/verify'));
  link.searchParams.set('token', token);
  if (input.next) link.searchParams.set('next', input.next);
  await sendMagicLink(c.env, email, link.toString(), code);
  // Same answer whether or not the email is known.
  return c.json({ ok: true });
});

/** The six-digit code from the same email: for when the email is read on another device. */
authRoutes.post('/auth/code', async (c) => {
  const input = parse(LoginCodeSchema, await readJson(c));
  const email = input.email.toLowerCase();
  if (!(await takeCode(c.env, email, input.code))) throw new ApiFailure('unauthorized', 'That code is wrong or has expired');
  return c.json<PasswordLoginResponse>({ session: await openSession(c.env, email) });
});

/**
 * The link in the email. Opening it changes nothing: mail scanners open every link before the
 * person does, and would use it up. The dashboard's page signs in with the POST below. The
 * token travels in the fragment, which browsers never send to a server.
 */
authRoutes.get('/auth/verify', (c) => {
  const dashboard = c.env.DASHBOARD_URL.replace(/\/$/, '');
  const token = c.req.query('token');
  if (!token) return c.redirect(`${dashboard}/sign-in?error=link_invalid`, 302);
  const next = NextPathSchema.safeParse(c.req.query('next'));
  const fragment = new URLSearchParams({ token, ...(next.success ? { next: next.data } : {}) });
  return c.redirect(`${dashboard}/auth/confirm#${fragment.toString()}`, 302);
});

/** Signs in with the link's token, once. */
authRoutes.post('/auth/verify', async (c) => {
  const { token } = parse(VerifyLinkSchema, await readJson(c));
  // Single use: the UPDATE only succeeds once. A guest's token (see email-codes.ts) is not a sign-in.
  const login = await c.env.DB.prepare(
    `UPDATE login_tokens SET used_at = ?1
      WHERE token_hash = ?2 AND used_at IS NULL AND expires_at > ?1 AND email NOT LIKE 'client:%'
      RETURNING email`,
  )
    .bind(nowIso(), await sha256Hex(token))
    .first<{ email: string }>();
  if (!login) throw new ApiFailure('unauthorized', 'That link was already used or has expired');
  return c.json<PasswordLoginResponse>({ session: await openSession(c.env, login.email) });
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
