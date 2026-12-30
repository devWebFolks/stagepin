import { z } from 'zod';
import type { AgentAccessInput, AgentDTO, AgentRequestDTO } from '@stagepin/shared/schemas';
import { bearerToken } from './auth';
import { base64url, isoIn, nowIso, randomToken, sha256Hex, signJwt, verifyJwt } from './crypto';
import type { Env, SessionUser } from './env';
import { ApiFailure } from './errors';
import { joinUrl } from './http';
import { requireProjectAccess } from './projects';

// How an AI agent gets to the comments of one site: OAuth 2.1 with PKCE, as MCP asks for it. The
// agent opens the dashboard in the browser, a member presses Allow there, and the agent takes its
// token itself. Nobody sees the token, and it opens that one site only.

const DAY_MS = 24 * 60 * 60 * 1000;
const CODE_TTL_MS = 60 * 1000;
/** An agent nobody uses for this long has to ask again. */
export const AGENT_IDLE_MS = 90 * DAY_MS;
/** How stale "last used" may get: an agent asks several times in a row. */
const USED_EVERY_MS = 5 * 60 * 1000;

/** Says what a token is for, wherever it turns up. */
const PREFIX = 'stagepin_agent_';

// ---- Addresses ----

/** Each site is a server of its own to agents, so that a token for one never fits another. */
export const agentUrl = (env: Env, projectId: string) => joinUrl(env.API_URL, `/v1/mcp/${encodeURIComponent(projectId)}`);

/** RFC 9728: who lets agents in. */
export const resourceMetadata = (env: Env, projectId: string) => ({
  resource: agentUrl(env, projectId),
  authorization_servers: [agentUrl(env, projectId)],
  bearer_methods_supported: ['header'],
});

/** RFC 8414, with the fields OpenID clients insist on: only their address can be served under the API's path. */
export function serverMetadata(env: Env, projectId: string) {
  const issuer = agentUrl(env, projectId);
  return {
    issuer,
    authorization_endpoint: joinUrl(env.DASHBOARD_URL, `/connect-agent/${encodeURIComponent(projectId)}`),
    token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    // There are no ID tokens, so no keys either.
    jwks_uri: `${issuer}/jwks`,
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
  };
}

// ---- Where an answer may go ----

/** Apps that open through an address of their own on this computer. */
const APP_SCHEMES = ['cursor:', 'vscode:', 'vscode-insiders:', 'windsurf:'];
/** Agents whose sign-in comes back through their own website. */
const AGENT_HOSTS = [
  'antigravity.google',
  'antigravity.google.com',
  'cursor.com',
  'www.cursor.com',
  'claude.ai',
  'claude.com',
  'chatgpt.com',
  'vscode.dev',
  'insiders.vscode.dev',
];

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const isLoopback = (url: URL) => url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

/**
 * Anyone can register an agent under any name, so the place the code goes to decides: this
 * computer or an agent known here. A link made to send the code elsewhere does not work.
 */
function redirectTarget(value: string): URL | null {
  const url = parseUrl(value);
  if (!url || url.hash || url.username || url.password) return null;
  const known = isLoopback(url) || APP_SCHEMES.includes(url.protocol) || (url.protocol === 'https:' && !url.port && AGENT_HOSTS.includes(url.hostname));
  return known ? url : null;
}

// ---- Registration (RFC 7591) ----

/** What goes wrong in OAuth itself, in its own words and shape. */
export class OAuthError extends Error {
  constructor(
    readonly code: 'invalid_request' | 'invalid_client_metadata' | 'invalid_redirect_uri' | 'invalid_grant' | 'unsupported_grant_type',
    message: string,
  ) {
    super(message);
  }
}

const RegistrationSchema = z.object({
  client_name: z.string().max(500).optional(),
  redirect_uris: z.array(z.string().max(500)).min(1).max(10),
});

/**
 * The client id carries what was registered, signed. So registering, which is open to everyone,
 * leaves nothing behind in the database.
 */
export async function registerAgent(env: Env, input: unknown) {
  const parsed = RegistrationSchema.safeParse(input);
  if (!parsed.success) throw new OAuthError('invalid_client_metadata', 'Send redirect_uris');
  const uris = parsed.data.redirect_uris.filter((uri) => redirectTarget(uri)).slice(0, 5);
  if (uris.length === 0) throw new OAuthError('invalid_redirect_uri', 'Use a redirect to this computer (http://localhost or http://127.0.0.1)');
  // Letters, digits and simple punctuation: the name stands in a question people answer. Some agents
  // add what they call this server, as in "Claude Code (bitmorepop-acme)".
  const name = (parsed.data.client_name ?? '').replace(/\s*\([^)]*\)\s*$/, '').replace(/[^\p{L}\p{N} ().,_-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'An AI agent';
  const iat = Math.floor(Date.now() / 1000);
  const clientId = await signJwt({ kind: 'agent', name, uris, iat, exp: iat + 10 * 365 * 24 * 60 * 60 }, env.JWT_SECRET);
  return {
    client_id: clientId,
    client_id_issued_at: iat,
    client_name: name,
    redirect_uris: uris,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

// ---- The question in the dashboard ----

/** Checks what the agent asked for. Nothing here may send the browser anywhere before it is checked. */
async function checkRequest(env: Env, user: SessionUser, projectId: string, input: AgentAccessInput) {
  const claims = await verifyJwt(input.clientId, env.JWT_SECRET);
  if (claims?.kind !== 'agent') throw new ApiFailure('validation', 'The agent is not registered. Start the sign-in in the agent again.');
  const target = redirectTarget(input.redirectUri);
  // On this computer agents take whichever port is free, so that part may differ (RFC 8252).
  if (!target || !(isLoopback(target) || (claims.uris as string[]).includes(input.redirectUri))) {
    throw new ApiFailure('validation', 'The agent asks to go to an address it did not register');
  }
  if (input.resource && input.resource.replace(/\/$/, '') !== agentUrl(env, projectId)) {
    throw new ApiFailure('validation', 'The agent asks for another address than the one it opened');
  }
  const project = await requireProjectAccess(env, user, projectId);
  return { project, target, name: claims.name as string };
}

function backTo(env: Env, projectId: string, input: AgentAccessInput, answer: Record<string, string>): string {
  const url = new URL(input.redirectUri);
  for (const [key, value] of Object.entries(answer)) url.searchParams.set(key, value);
  if (input.state !== undefined) url.searchParams.set('state', input.state);
  // RFC 9207: the agent checks that the answer comes from where it asked.
  url.searchParams.set('iss', agentUrl(env, projectId));
  return url.toString();
}

export async function describeRequest(env: Env, user: SessionUser, projectId: string, input: AgentAccessInput): Promise<AgentRequestDTO> {
  const { project, target, name } = await checkRequest(env, user, projectId, input);
  return {
    agent: name,
    site: project.name,
    // An app on this computer, or the website the answer goes to.
    host: target.protocol === 'https:' ? target.hostname : null,
    cancelUrl: backTo(env, projectId, input, { error: 'access_denied' }),
  };
}

export async function allowAgent(env: Env, user: SessionUser, projectId: string, input: AgentAccessInput): Promise<string> {
  const { name } = await checkRequest(env, user, projectId, input);
  const code = randomToken();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM agent_codes WHERE expires_at < ?').bind(nowIso()),
    env.DB.prepare(
      `INSERT INTO agent_codes (code_hash, project_id, user_id, agent_name, client_hash, redirect_uri, code_challenge, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(await sha256Hex(code), projectId, user.userId, name, await sha256Hex(input.clientId), input.redirectUri, input.codeChallenge, isoIn(CODE_TTL_MS)),
  ]);
  return backTo(env, projectId, input, { code });
}

// ---- The token ----

const TokenSchema = z.object({
  code: z.string().max(200),
  client_id: z.string().max(8000),
  redirect_uri: z.string().max(500),
  code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});

/** Trades the code from the browser for the token. */
export async function takeToken(env: Env, projectId: string, form: Record<string, unknown>) {
  if (form.grant_type !== 'authorization_code') throw new OAuthError('unsupported_grant_type', 'Only authorization_code works here');
  const parsed = TokenSchema.safeParse(form);
  if (!parsed.success) throw new OAuthError('invalid_request', 'Send code, client_id, redirect_uri and code_verifier');
  const { code, client_id, redirect_uri, code_verifier } = parsed.data;
  // Gone with the first try, whether it fits or not.
  const row = await env.DB.prepare('DELETE FROM agent_codes WHERE code_hash = ? RETURNING project_id, user_id, agent_name, client_hash, redirect_uri, code_challenge, expires_at')
    .bind(await sha256Hex(code))
    .first<{ project_id: string; user_id: string; agent_name: string; client_hash: string; redirect_uri: string; code_challenge: string; expires_at: string }>();
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code_verifier))));
  const fits =
    row &&
    row.expires_at > nowIso() &&
    row.project_id === projectId &&
    row.client_hash === (await sha256Hex(client_id)) &&
    row.redirect_uri === redirect_uri &&
    row.code_challenge === challenge;
  if (!fits) throw new OAuthError('invalid_grant', 'This code does not work any more. Start the sign-in again.');

  const token = PREFIX + randomToken();
  await env.DB.prepare('INSERT INTO agent_grants (id, project_id, user_id, agent_name, token_hash) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), row.project_id, row.user_id, row.agent_name, await sha256Hex(token))
    .run();
  // It has no end date to tell: it works until someone disconnects the agent or forgets it for long.
  return { access_token: token, token_type: 'Bearer' };
}

export type Agent = { projectId: string; userId: string };

/**
 * The site and the member behind a token. The member must still be on the site's team. `projectId`
 * is the site in the address; tokens from before there were such addresses come without it.
 */
export async function requireAgent(env: Env, authorization: string | undefined, projectId?: string): Promise<Agent> {
  const token = bearerToken(authorization);
  const row =
    token?.startsWith(PREFIX) &&
    (await env.DB.prepare(
      `SELECT g.id, g.project_id, g.user_id, g.last_used_at FROM agent_grants g JOIN projects p ON p.id = g.project_id
        WHERE g.token_hash = ? AND COALESCE(g.last_used_at, g.created_at) > ?
          AND (EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = p.workspace_id AND m.user_id = g.user_id)
            OR EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = g.user_id))`,
    )
      .bind(await sha256Hex(token), isoIn(-AGENT_IDLE_MS))
      .first<{ id: string; project_id: string; user_id: string; last_used_at: string | null }>());
  if (!row || (projectId !== undefined && row.project_id !== projectId)) {
    throw new ApiFailure('unauthorized', token ? 'The agent is not connected any more. Sign in again.' : 'Sign in to connect the agent.');
  }
  if (!row.last_used_at || row.last_used_at < isoIn(-USED_EVERY_MS)) {
    await env.DB.prepare('UPDATE agent_grants SET last_used_at = ? WHERE id = ?').bind(nowIso(), row.id).run();
  }
  return { projectId: row.project_id, userId: row.user_id };
}

// ---- The list in the dashboard ----

/** The caller's own agents on the site, the latest first. */
export async function listAgents(env: Env, projectId: string, userId: string): Promise<AgentDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, agent_name, created_at, last_used_at FROM agent_grants
      WHERE project_id = ? AND user_id = ? AND COALESCE(last_used_at, created_at) > ? ORDER BY created_at DESC, id`,
  )
    .bind(projectId, userId, isoIn(-AGENT_IDLE_MS))
    .all<{ id: string; agent_name: string; created_at: string; last_used_at: string | null }>();
  return results.map((r) => ({ id: r.id, name: r.agent_name, createdAt: r.created_at, lastUsedAt: r.last_used_at }));
}

export async function disconnectAgent(env: Env, projectId: string, userId: string, id: string): Promise<void> {
  await env.DB.prepare('DELETE FROM agent_grants WHERE id = ? AND project_id = ? AND user_id = ?').bind(id, projectId, userId).run();
}

/** Daily: agents that would have to sign in again anyway, and codes nobody took. */
export async function dropIdleAgents(env: Env, now: number): Promise<void> {
  await env.DB.prepare('DELETE FROM agent_grants WHERE COALESCE(last_used_at, created_at) < ?').bind(new Date(now - AGENT_IDLE_MS).toISOString()).run();
  await env.DB.prepare('DELETE FROM agent_codes WHERE expires_at < ?').bind(new Date(now).toISOString()).run();
}
