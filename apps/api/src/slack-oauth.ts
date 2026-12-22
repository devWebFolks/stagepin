import { SlackWebhookUrlSchema } from '@stagepin/shared/schemas';
import { signJwt, verifyJwt } from './crypto';
import type { Env } from './env';

/**
 * One-click "Connect Slack" (OAuth 2.0) with our own Slack app.
 *
 * The app asks only for `incoming-webhook`: Slack shows its own channel picker on the
 * consent screen and hands back a webhook that can post to that one channel and read
 * nothing. We keep that webhook and drop the bot token, which we have no use for.
 *
 * Slack returns the browser to the dashboard (/slack/callback), not to the API: only the
 * dashboard holds the session, so the code is redeemed by the signed-in person who asked.
 *
 * Off unless SLACK_CLIENT_ID and SLACK_CLIENT_SECRET are set.
 */

const DEFAULT_AUTH_URL = 'https://slack.com/oauth/v2/authorize';
const DEFAULT_TOKEN_URL = 'https://slack.com/api/oauth.v2.access';
const STATE_TTL_S = 10 * 60;
const TIMEOUT_MS = 10_000;

export function slackAppEnabled(env: Env): boolean {
  return Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET);
}

function redirectUri(env: Env): string {
  return `${env.DASHBOARD_URL.replace(/\/$/, '')}/slack/callback`;
}

/** Slack's consent screen, with a signed state that ties the answer to this person and site. */
export async function slackAuthorizeUrl(env: Env, projectId: string, userId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const state = await signJwt({ kind: 'slack_state', pid: projectId, uid: userId, iat: now, exp: now + STATE_TTL_S }, env.JWT_SECRET);
  const url = new URL(env.SLACK_AUTH_URL ?? DEFAULT_AUTH_URL);
  url.searchParams.set('client_id', env.SLACK_CLIENT_ID!);
  url.searchParams.set('scope', 'incoming-webhook');
  url.searchParams.set('redirect_uri', redirectUri(env));
  url.searchParams.set('state', state);
  return url.toString();
}

export async function slackStateMatches(env: Env, token: string, projectId: string, userId: string): Promise<boolean> {
  const state = await verifyJwt(token, env.JWT_SECRET);
  return state?.kind === 'slack_state' && state.pid === projectId && state.uid === userId;
}

type SlackAccessResponse = {
  ok?: boolean;
  error?: string;
  team?: { name?: string } | null;
  incoming_webhook?: { url?: string; channel?: string };
};

export type SlackHook = { webhookUrl: string; place: { channel?: string; team?: string } };

/** Swaps the one-time code for the channel's webhook. Throws with a short reason on failure. */
export async function exchangeSlackCode(env: Env, code: string): Promise<SlackHook> {
  const res = await fetch(env.SLACK_TOKEN_URL ?? DEFAULT_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.SLACK_CLIENT_ID!,
      client_secret: env.SLACK_CLIENT_SECRET!,
      redirect_uri: redirectUri(env),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Slack responded ${res.status}`);
  // Slack reports failures as 200 with `ok: false`.
  const data = (await res.json()) as SlackAccessResponse;
  if (!data.ok) throw new Error(`Slack refused the code: ${data.error ?? 'unknown'}`);
  const url = SlackWebhookUrlSchema.safeParse(data.incoming_webhook?.url);
  if (!url.success) throw new Error('Slack returned no usable webhook');
  const channel = data.incoming_webhook?.channel;
  const team = data.team?.name;
  return { webhookUrl: url.data, place: { ...(channel ? { channel } : {}), ...(team ? { team } : {}) } };
}
