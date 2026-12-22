import { isoIn, nowIso, randomToken, sha256Hex } from './crypto';
import type { Env } from './env';
import { ApiFailure } from './errors';

// Six-digit codes sent by email: for signing in, and for a guest who gives an email someone
// already comments under. `subject` is whom a code is for: the email itself when signing in,
// clientSubject() for a guest, so that one kind of code never works as the other.

const TTL_MS = 15 * 60 * 1000;
const PER_SUBJECT_PER_HOUR = 5;
export const PER_IP_PER_HOUR = 20;
/** Wrong tries one emailed code allows. With 5 codes an hour, guessing stays out of reach. */
const CODE_ATTEMPTS = 5;

/** Never a valid email, so nobody can sign in to the dashboard with a guest's code. */
export const clientSubject = (workspaceId: string, email: string) => `client:${workspaceId}:${email}`;

/** Six digits, every value equally likely. */
function randomCode(): string {
  const limit = 4_294_000_000; // a multiple of 1e6 below 2^32, so there is no bias
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n! < limit) return String(n! % 1_000_000).padStart(6, '0');
  }
}

const codeHash = (subject: string, code: string) => sha256Hex(`${subject}:${code}`);

/** Makes a code and a link token that work once, within the hourly limits. */
export async function issueCode(env: Env, subject: string, ip: string): Promise<{ code: string; token: string }> {
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const counts = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM login_tokens WHERE email = ?1 AND created_at > ?3) AS by_subject,
       (SELECT COUNT(*) FROM login_tokens WHERE request_ip = ?2 AND created_at > ?3) AS by_ip`,
  )
    .bind(subject, ip, hourAgo)
    .first<{ by_subject: number; by_ip: number }>();
  if ((counts?.by_subject ?? 0) >= PER_SUBJECT_PER_HOUR || (counts?.by_ip ?? 0) >= PER_IP_PER_HOUR) {
    throw new ApiFailure('rate_limited', 'Too many codes requested. Try again in an hour.');
  }
  const token = randomToken();
  const code = randomCode();
  await env.DB.prepare(
    'INSERT INTO login_tokens (id, email, token_hash, code_hash, expires_at, request_ip) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(crypto.randomUUID(), subject, await sha256Hex(token), await codeHash(subject, code), isoIn(TTL_MS), ip)
    .run();
  return { code, token };
}

/**
 * Uses a code up; false when it is wrong or late. Any of the subject's live codes works. A
 * wrong one counts against every live code of that subject.
 */
export async function takeCode(env: Env, subject: string, code: string): Promise<boolean> {
  const now = nowIso();
  const taken = await env.DB.prepare(
    `UPDATE login_tokens SET used_at = ?1
      WHERE id = (
        SELECT id FROM login_tokens
         WHERE email = ?2 AND code_hash = ?3 AND used_at IS NULL AND expires_at > ?1 AND code_attempts < ?4
         ORDER BY created_at DESC LIMIT 1)
        AND used_at IS NULL
      RETURNING id`,
  )
    .bind(now, subject, await codeHash(subject, code), CODE_ATTEMPTS)
    .first<{ id: string }>();
  if (taken) return true;
  await env.DB.prepare(
    'UPDATE login_tokens SET code_attempts = code_attempts + 1 WHERE email = ?1 AND used_at IS NULL AND expires_at > ?2',
  )
    .bind(subject, now)
    .run();
  return false;
}
