import type { ProjectNotificationsResponse } from '@stagepin/shared/schemas';
import { decryptText, encryptText } from './crypto';
import type { Env } from './env';
import { loadVideoAccount } from './recordings';
import { siteOwner } from './projects';
import { slackAppEnabled } from './slack-oauth';

/** Channel kinds a project can send alerts to. Email and others are added here later. */
export type NotificationKind = 'slack';

type Row = { kind: NotificationKind; hint: string; config_enc: string; created_at: string };

/** `channel` and `team` are known only when Slack itself told us (one-click connect). */
type SlackConfig = { webhookUrl?: string; channel?: string; team?: string };

/** Last characters of the webhook, enough to tell two webhooks apart without revealing it. */
export const webhookHint = (url: string) => `…${url.slice(-6)}`;

async function readConfig(env: Env, encrypted: string | undefined): Promise<SlackConfig> {
  const plain = await decryptText(encrypted, env.JWT_SECRET);
  return plain ? (JSON.parse(plain) as SlackConfig) : {};
}

export async function loadNotifications(env: Env, projectId: string): Promise<ProjectNotificationsResponse> {
  const { results } = await env.DB.prepare('SELECT kind, hint, config_enc, created_at FROM project_notifications WHERE project_id = ?')
    .bind(projectId)
    .all<Row>();
  const slack = results.find((r) => r.kind === 'slack');
  const config = await readConfig(env, slack?.config_enc);
  return {
    slack: {
      connected: Boolean(slack),
      hint: slack?.hint ?? null,
      connectedAt: slack?.created_at ?? null,
      channel: config.channel ?? null,
      team: config.team ?? null,
      oneClick: slackAppEnabled(env),
    },
    vimeo: await loadVideoAccount(env, (await siteOwner(env, projectId)).workspaceId),
  };
}

export async function saveSlackWebhook(
  env: Env,
  projectId: string,
  url: string,
  userId: string,
  place: { channel?: string; team?: string } = {},
): Promise<void> {
  const config = await encryptText(JSON.stringify({ webhookUrl: url, ...place } satisfies SlackConfig), env.JWT_SECRET);
  await env.DB.prepare(
    `INSERT INTO project_notifications (project_id, kind, config_enc, hint, created_by)
     VALUES (?, 'slack', ?, ?, ?)
     ON CONFLICT (project_id, kind) DO UPDATE
       SET config_enc = EXCLUDED.config_enc, hint = EXCLUDED.hint, created_by = EXCLUDED.created_by,
           created_at = iso_now(), updated_at = iso_now()`,
  )
    .bind(projectId, config, webhookHint(url), userId)
    .run();
}

export async function removeNotification(env: Env, projectId: string, kind: NotificationKind): Promise<void> {
  await env.DB.prepare('DELETE FROM project_notifications WHERE project_id = ? AND kind = ?').bind(projectId, kind).run();
}

/** The project's Slack webhook URL, or null when Slack is not connected. */
export async function slackWebhookFor(env: Env, projectId: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT config_enc FROM project_notifications WHERE project_id = ? AND kind = 'slack'")
    .bind(projectId)
    .first<{ config_enc: string }>();
  return (await readConfig(env, row?.config_enc)).webhookUrl ?? null;
}
