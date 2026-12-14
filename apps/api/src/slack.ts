import { BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';
import { slackWebhookFor } from './notifications';

/** Longest comment text shown in Slack; the rest is cut with an ellipsis. */
const EXCERPT = 500;
/** Slack should answer fast; a slow webhook must never hold the function open for long. */
const TIMEOUT_MS = 5_000;

export type SlackCommentAlert = {
  projectId: string;
  projectName: string;
  number: number;
  isReply: boolean;
  isGuest: boolean;
  author: string;
  body: string;
  pageUrl: string;
  pagePath: string;
};

/** Slack mrkdwn treats &, < and > as control characters: escape what people typed. */
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** One line of text, so a comment cannot shape the message around it. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Builds the Slack message (plain text fallback plus one mrkdwn section). */
export function slackMessage(alert: SlackCommentAlert, dashboardUrl: string): { text: string; blocks: unknown[] } {
  const project = escape(oneLine(alert.projectName));
  const author = escape(oneLine(alert.author)) + (alert.isGuest ? ' (guest)' : '');
  const body = oneLine(alert.body);
  const excerpt = escape(body.length > EXCERPT ? `${body.slice(0, EXCERPT)}…` : body);
  const what = alert.isReply ? `replied in #${alert.number}` : `left comment #${alert.number}`;
  const dashboard = `${dashboardUrl.replace(/\/$/, '')}/projects/${alert.projectId}`;
  const page = escape(alert.pagePath || '/');

  const text = `${oneLine(alert.projectName)}: ${oneLine(alert.author)} ${what} on ${alert.pagePath}`;
  const mrkdwn =
    `*${project}* · ${author} ${what} on <${alert.pageUrl}|${page}>\n` +
    `>${excerpt}\n` +
    `<${dashboard}|Open in ${BRAND.name}>`;
  return { text, blocks: [{ type: 'section', text: { type: 'mrkdwn', text: mrkdwn } }] };
}

/** Posts one payload to a Slack Incoming Webhook. Throws with a short reason when Slack refuses it. */
async function post(webhookUrl: string, payload: unknown): Promise<void> {
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    // Slack redirects some unknown webhooks to its website; following that would look like success.
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Slack answers with a plain-text reason such as `no_service` or `channel_is_archived`.
  if (!res.ok) throw new Error(`Slack responded ${res.status}: ${(await res.text()).slice(0, 100)}`);
}

export type SlackApprovalAlert = {
  projectId: string;
  projectName: string;
  author: string;
  round: { number: number; name: string };
  /** False when the client took the approval back. */
  approved: boolean;
  openComments: number;
};

/** "Dana approved Round 2", with a link to the round's report. */
export function slackApprovalMessage(alert: SlackApprovalAlert, dashboardUrl: string): { text: string; blocks: unknown[] } {
  const did = alert.approved ? 'approved' : 'withdrew the approval of';
  const round = oneLine(alert.round.name);
  const left = alert.openComments === 1 ? '1 comment is still open.' : `${alert.openComments} comments are still open.`;
  const report = `${dashboardUrl.replace(/\/$/, '')}/projects/${alert.projectId}/rounds/${alert.round.number}`;
  const lines = [
    `${alert.approved ? ':white_check_mark: ' : ''}*${escape(oneLine(alert.projectName))}* · ${escape(oneLine(alert.author))} (guest) ${did} *${escape(round)}*`,
    ...(alert.approved && alert.openComments > 0 ? [left] : []),
    `<${report}|Open the round report>`,
  ];
  return {
    text: `${oneLine(alert.projectName)}: ${oneLine(alert.author)} ${did} ${round}`,
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }],
  };
}

/** Looks up the project's webhook and posts the message. Never throws: a Slack outage must not fail a comment. */
async function deliver(env: Env, projectId: string, message: { text: string; blocks: unknown[] }): Promise<void> {
  try {
    const webhookUrl = await slackWebhookFor(env, projectId);
    if (!webhookUrl) return;
    await post(webhookUrl, { ...message, unfurl_links: false, unfurl_media: false });
  } catch (error) {
    console.error('[slack] alert failed', error);
  }
}

/**
 * Sends a new-comment alert to the project's Slack channel, if one is connected in the
 * project settings, without delaying the response.
 */
export function notifySlack(env: Env, alert: SlackCommentAlert): void {
  const sending = deliver(env, alert.projectId, slackMessage(alert, env.DASHBOARD_URL));
  env.waitUntil?.(sending);
}

/** Tells the project's Slack channel that a client approved a round or took that back. */
export function notifySlackApproval(env: Env, alert: SlackApprovalAlert): void {
  const sending = deliver(env, alert.projectId, slackApprovalMessage(alert, env.DASHBOARD_URL));
  env.waitUntil?.(sending);
}

/** Sends a test message, so people see right away whether the webhook works. Throws on failure. */
export async function sendSlackTest(webhookUrl: string, projectName: string): Promise<void> {
  const name = escape(oneLine(projectName));
  await post(webhookUrl, {
    text: `${BRAND.name} is connected: new comments on ${oneLine(projectName)} will show up here.`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `:white_check_mark: *${BRAND.name} is connected.* New comments and replies on *${name}* will show up here.` } },
    ],
  });
}
