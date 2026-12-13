import type { NotificationChannelDTO, ProjectNotificationsResponse } from '@stagepin/shared/schemas';
import { decryptText, encryptText } from './crypto';
import type { Env } from './env';

/** Channel kinds a project can send alerts to. Email and others are added here later. */
export type NotificationKind = 'slack';

type Row = { kind: NotificationKind; hint: string; created_at: string };

const disconnected: NotificationChannelDTO = { connected: false, hint: null, connectedAt: null };

/** Last characters of the webhook, enough to tell two webhooks apart without revealing it. */
export const webhookHint = (url: string) => `…${url.slice(-6)}`;

export async function loadNotifications(env: Env, projectId: string): Promise<ProjectNotificationsResponse> {
  const { results } = await env.DB.prepare('SELECT kind, hint, created_at FROM project_notifications WHERE project_id = ?')
    .bind(projectId)
    .all<Row>();
  const slack = results.find((r) => r.kind === 'slack');
  return { slack: slack ? { connected: true, hint: slack.hint, connectedAt: slack.created_at } : disconnected };
}

export async function saveSlackWebhook(env: Env, projectId: string, url: string, userId: string): Promise<void> {
  const config = await encryptText(JSON.stringify({ webhookUrl: url }), env.JWT_SECRET);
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
  const plain = await decryptText(row?.config_enc, env.JWT_SECRET);
  if (!plain) return null;
  const config = JSON.parse(plain) as { webhookUrl?: string };
  return config.webhookUrl ?? null;
}
