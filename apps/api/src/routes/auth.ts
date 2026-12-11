import { Hono } from 'hono';
import { MagicLinkRequestSchema, NextPathSchema, type MeResponse } from '@stagepin/shared/schemas';
import { bearerToken, requireSession, SESSION_TTL_MS } from '../auth';
import { isoIn, nowIso, randomToken, sha256Hex } from '../crypto';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { clientIp, joinUrl, parse, readJson } from '../http';
import { sendMagicLink } from '../mail';

const LOGIN_TOKEN_TTL_MS = 15 * 60 * 1000;
const PER_EMAIL_PER_HOUR = 5;
const PER_IP_PER_HOUR = 20;

export const authRoutes = new Hono<AppEnv>();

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
    throw new ApiFailure('rate_limited', 'Too many sign-in requests, try again later');
  }

  const token = randomToken();
  await c.env.DB.prepare(
    'INSERT INTO login_tokens (id, email, token_hash, expires_at, request_ip) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(crypto.randomUUID(), email, await sha256Hex(token), isoIn(LOGIN_TOKEN_TTL_MS), ip)
    .run();

  const link = new URL(joinUrl(c.env.API_URL, '/v1/auth/verify'));
  link.searchParams.set('token', token);
  if (input.next) link.searchParams.set('next', input.next);
  await sendMagicLink(c.env, email, link.toString());
  // Same answer whether or not the email is known.
  return c.json({ ok: true });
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

  let user = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(login.email).first<{ id: string }>();
  if (!user) {
    // First verified sign-in: user, workspace and owner membership together.
    const userId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const local = login.email.split('@')[0] ?? 'My';
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO users (id, email) VALUES (?, ?)').bind(userId, login.email),
      c.env.DB.prepare('INSERT INTO workspaces (id, name) VALUES (?, ?)').bind(workspaceId, `${local}'s workspace`),
      c.env.DB.prepare('INSERT INTO workspace_members (id, workspace_id, user_id, role) VALUES (?, ?, ?, ?)').bind(
        crypto.randomUUID(),
        workspaceId,
        userId,
        'owner',
      ),
    ]);
    user = { id: userId };
  }

  const sessionToken = randomToken();
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
    .bind(crypto.randomUUID(), user.id, await sha256Hex(sessionToken), isoIn(SESSION_TTL_MS))
    .run();
  // The token travels in the fragment, which browsers never send to a server. The
  // dashboard stores it and removes it from the address bar.
  const fragment = new URLSearchParams({ session: sessionToken, next });
  return c.redirect(`${dashboard}/auth/callback#${fragment.toString()}`, 302);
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
  return c.json<MeResponse>({ user: { id: session.userId, email: session.email }, workspace: ws });
});
