import type { AgentKeyResponse } from '@stagepin/shared/schemas';
import { bearerToken } from './auth';
import { decryptText, encryptText, isoIn, nowIso, randomToken, sha256Hex } from './crypto';
import type { Env } from './env';
import { ApiFailure } from './errors';

// A key connects an AI agent to one site, on behalf of the member who made it.

/** Says what the key is for, wherever it turns up. */
const PREFIX = 'stagepin_agent_';

type Row = { token_enc: string; last_used_at: string | null };

/** The member's key for the site, made when there is none yet. */
export async function ensureAgentKey(env: Env, projectId: string, userId: string): Promise<AgentKeyResponse> {
  const find = () =>
    env.DB.prepare('SELECT token_enc, last_used_at FROM agent_keys WHERE project_id = ? AND user_id = ?').bind(projectId, userId).first<Row>();
  const kept = await find();
  const known = kept && (await decryptText(kept.token_enc, env.JWT_SECRET));
  if (known) return { key: known, lastUsedAt: kept.last_used_at };

  // A key that cannot be read any more (another signing secret) makes room for a new one. Two
  // requests at once keep the first key, and both show it.
  const key = PREFIX + randomToken();
  await env.DB.prepare(
    `INSERT INTO agent_keys (project_id, user_id, token_hash, token_enc) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (project_id, user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, token_enc = EXCLUDED.token_enc,
           created_at = iso_now(), last_used_at = NULL
       WHERE agent_keys.token_enc = ?5`,
  )
    .bind(projectId, userId, await sha256Hex(key), await encryptText(key, env.JWT_SECRET), kept?.token_enc ?? '')
    .run();
  const saved = await find();
  const plain = saved && (await decryptText(saved.token_enc, env.JWT_SECRET));
  if (!plain) throw new Error('The agent key was not saved');
  return { key: plain, lastUsedAt: saved.last_used_at };
}

export async function removeAgentKey(env: Env, projectId: string, userId: string): Promise<void> {
  await env.DB.prepare('DELETE FROM agent_keys WHERE project_id = ? AND user_id = ?').bind(projectId, userId).run();
}

/** How stale "last used" may get: an agent asks several times in a row. */
const USED_EVERY_MS = 5 * 60 * 1000;

export type Agent = { projectId: string; userId: string };

/** The site and the member behind a key. The member must still be on the site's team. */
export async function requireAgent(env: Env, authorization: string | undefined): Promise<Agent> {
  const token = bearerToken(authorization);
  const row =
    token?.startsWith(PREFIX) &&
    (await env.DB.prepare(
      `SELECT k.project_id, k.user_id, k.last_used_at FROM agent_keys k JOIN projects p ON p.id = k.project_id
        WHERE k.token_hash = ?
          AND (EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = p.workspace_id AND m.user_id = k.user_id)
            OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = k.user_id))`,
    )
      .bind(await sha256Hex(token))
      .first<{ project_id: string; user_id: string; last_used_at: string | null }>());
  if (!row) throw new ApiFailure('unauthorized', 'This key does not work any more. Connect the agent again in Stagepin.');
  if (!row.last_used_at || row.last_used_at < isoIn(-USED_EVERY_MS)) {
    await env.DB.prepare('UPDATE agent_keys SET last_used_at = ? WHERE project_id = ? AND user_id = ?').bind(nowIso(), row.project_id, row.user_id).run();
  }
  return { projectId: row.project_id, userId: row.user_id };
}
