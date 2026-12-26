import { isoIn } from './crypto';
import type { Statement } from './db';
import type { Env } from './env';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Requests that share one of `keys` wait for each other until the transaction ends. It goes
 * first in a batch that counts and then writes: otherwise many requests at once all count
 * before any of them has written, and a limit lets every one through.
 */
export function lockStatement(env: Env, ...keys: string[]): Statement {
  // Always in the same order, so that two requests never wait for each other in a circle.
  return env.DB.prepare(
    `SELECT pg_advisory_xact_lock(k) FROM (SELECT DISTINCT hashtext(value) AS k FROM jsonb_array_elements_text(?::text::jsonb) ORDER BY 1) AS keys`,
  ).bind(JSON.stringify(keys));
}

/** Mentions and invites emailed in a day, all sites together. Resend's free plan sends 100: the rest is for sign-in codes. */
export const NOTICES_PER_DAY = 60;
/** By one site, so that it cannot use up everyone's. */
export const PROJECT_NOTICES_PER_DAY = 30;

/** Counts one more mention or invite email; false when today's are used up and it must not be sent. */
export async function reserveNotice(env: Env, projectId: string): Promise<boolean> {
  const [, saved] = await env.DB.batch([
    lockStatement(env, 'notices'),
    env.DB.prepare(
      `INSERT INTO mail_log (project_id) SELECT ?1::text
        WHERE (SELECT COUNT(*) FROM mail_log WHERE created_at > ?2) < ?3::int
          AND (SELECT COUNT(*) FROM mail_log WHERE created_at > ?2 AND project_id = ?1::text) < ?4::int
       RETURNING project_id`,
    ).bind(projectId, isoIn(-DAY_MS), env.NOTICES_PER_DAY ?? NOTICES_PER_DAY, PROJECT_NOTICES_PER_DAY),
  ]);
  return (saved?.results.length ?? 0) > 0;
}
