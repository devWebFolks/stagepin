import { BRAND } from '@stagepin/shared/brand';
import type { Env } from './env';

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

/** Posts one alert to the Slack Incoming Webhook. Never throws: a Slack outage must not fail a comment. */
async function post(env: Env, alert: SlackCommentAlert): Promise<void> {
  try {
    const res = await fetch(env.SLACK_WEBHOOK_URL as string, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...slackMessage(alert, env.DASHBOARD_URL), unfurl_links: false, unfurl_media: false }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error(`[slack] webhook responded ${res.status}`);
  } catch (error) {
    console.error('[slack] webhook failed', error);
  }
}

/**
 * Sends a new-comment alert to Slack without delaying the response. Off when
 * SLACK_WEBHOOK_URL is not set (local dev, tests, or after the secret is deleted).
 */
export function notifySlack(env: Env, alert: SlackCommentAlert): void {
  if (!env.SLACK_WEBHOOK_URL) return;
  const sending = post(env, alert);
  env.waitUntil?.(sending);
}
