import { isoIn, nowIso, randomToken, sha256Hex } from './crypto';
import type { Env } from './env';
import { ApiFailure } from './errors';
import { lockStatement } from './limits';

// Six-digit codes sent by email: for signing in, and for a guest who gives an email someone
// already comments under. `subject` is whom a code is for: the email itself when signing in,
// clientSubject() for a guest, so that one kind of code never works as the other.

const TTL_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const PER_SUBJECT_PER_HOUR = 5;
export const PER_IP_PER_HOUR = 20;
/** Emails with a code one address can cause in a day: they count towards the mail plan's daily limit. */
export const CODES_PER_IP_PER_DAY = 40;
/** Tries one emailed code allows. With 5 codes an hour, guessing stays out of reach. */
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
  const token = randomToken();
  const code = randomCode();
  const [, saved] = await env.DB.batch([
    lockStatement(env, `code:${subject}`, `ip:${ip}`),
    env.DB.prepare(
      `INSERT INTO login_tokens (id, email, token_hash, code_hash, expires_at, request_ip)
       SELECT ?1::text, ?2::text, ?3::text, ?4::text, ?5::text, ?6::text
        WHERE (SELECT COUNT(*) FROM login_tokens WHERE email = ?2::text AND created_at > ?7) < ?8::int
          AND (SELECT COUNT(*) FROM login_tokens WHERE request_ip = ?6::text AND created_at > ?7) < ?9::int
          AND (SELECT COUNT(*) FROM login_tokens WHERE request_ip = ?6::text AND created_at > ?10 AND code_hash IS NOT NULL) < ?11::int
       RETURNING id`,
    ).bind(
      crypto.randomUUID(),
      subject,
      await sha256Hex(token),
      await codeHash(subject, code),
      isoIn(TTL_MS),
      ip,
      isoIn(-HOUR_MS),
      PER_SUBJECT_PER_HOUR,
      PER_IP_PER_HOUR,
      isoIn(-24 * HOUR_MS),
      CODES_PER_IP_PER_DAY,
    ),
  ]);
  if (!saved?.results.length) throw new ApiFailure('rate_limited', 'Too many codes requested. Try again later.');
  return { code, token };
}

/**
 * Counts one try to sign in from this address before the code or password is looked at, and
 * returns its id; throws when the address has used up its tries. The row can never sign anyone in.
 */
export async function countAttempt(env: Env, what: string, ip: string): Promise<string> {
  const id = crypto.randomUUID();
  const now = nowIso();
  const [, saved] = await env.DB.batch([
    lockStatement(env, `ip:${ip}`),
    env.DB.prepare(
      `INSERT INTO login_tokens (id, email, token_hash, expires_at, used_at, request_ip)
       SELECT ?1::text, ?2::text, ?3::text, ?4::text, ?4::text, ?5::text
        WHERE (SELECT COUNT(*) FROM login_tokens WHERE request_ip = ?5::text AND created_at > ?6) < ?7::int
       RETURNING id`,
    ).bind(id, what, await sha256Hex(randomToken()), now, ip, isoIn(-HOUR_MS), PER_IP_PER_HOUR),
  ]);
  if (!saved?.results.length) throw new ApiFailure('rate_limited', 'Too many sign-in attempts. Try again in an hour.');
  return id;
}

/** A try that succeeded does not count: an office shares one address. */
export async function forgetAttempt(env: Env, id: string): Promise<void> {
  await env.DB.prepare('DELETE FROM login_tokens WHERE id = ?').bind(id).run();
}

/**
 * Uses a code up; false when it is wrong or late. Any of the subject's live codes works. Each
 * try is counted against all of them first and compared after that, so tries sent at the same
 * moment cannot get past the limit.
 */
export async function takeCode(env: Env, subject: string, code: string): Promise<boolean> {
  const now = nowIso();
  const { results: live } = await env.DB.prepare(
    `UPDATE login_tokens SET code_attempts = code_attempts + 1
      WHERE email = ?1 AND code_hash IS NOT NULL AND used_at IS NULL AND expires_at > ?2 AND code_attempts < ?3
      RETURNING id, code_hash`,
  )
    .bind(subject, now, CODE_ATTEMPTS)
    .all<{ id: string; code_hash: string }>();
  const hash = await codeHash(subject, code);
  const match = live.find((row) => row.code_hash === hash);
  if (!match) return false;
  const used = await env.DB.prepare('UPDATE login_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(now, match.id).run();
  return used.meta.changes > 0;
}
