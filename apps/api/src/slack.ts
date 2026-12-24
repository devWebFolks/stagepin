import { BRAND } from '@stagepin/shared/brand';
import { pageLabel } from '@stagepin/shared/page';
import type { Env } from './env';
import { teamPageLink } from './links';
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
  /** The reply opened a resolved comment again. */
  reopened?: boolean;
  isGuest: boolean;
  author: string;
  /** A client's email, shown next to their name so the team knows who wrote. */
  authorEmail?: string | null;
  body: string;
  pageUrl: string;
  pagePath: string;
};

/** Slack mrkdwn treats &, < and > as control characters: escape what people typed. */
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** One line of text, so a comment cannot shape the message around it. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Builds the Slack message (plain text fallback plus one mrkdwn section). `link` opens the page. */
export function slackMessage(alert: SlackCommentAlert, dashboardUrl: string, link = alert.pageUrl): { text: string; blocks: unknown[] } {
  const project = escape(oneLine(alert.projectName));
  const who = alert.authorEmail ? `guest, ${alert.authorEmail}` : 'guest';
  const author = escape(oneLine(alert.author)) + (alert.isGuest ? ` (${escape(oneLine(who))})` : '');
  const body = oneLine(alert.body);
  const excerpt = escape(body.length > EXCERPT ? `${body.slice(0, EXCERPT)}…` : body);
  const what = alert.isReply ? `${alert.reopened ? 'reopened' : 'replied in'} #${alert.number}` : `left comment #${alert.number}`;
  const dashboard = `${dashboardUrl.replace(/\/$/, '')}/projects/${alert.projectId}`;
  const page = escape(pageLabel(alert.pagePath || '/'));

  const text = `${oneLine(alert.projectName)}: ${oneLine(alert.author)} ${what} on ${pageLabel(alert.pagePath || '/')}`;
  const mrkdwn =
    `*${project}* · ${author} ${what} on <${escape(link)}|${page}>\n` +
    `>${excerpt}\n` +
    `<${dashboard}|Open in ${BRAND.name}>`;
  return { text, blocks: [{ type: 'section', text: { type: 'mrkdwn', text: mrkdwn } }] };
}

/** Posts one payload to a Slack Incoming Webhook. Throws with a short reason when Slack refuses it. */
async function post(env: Env, webhookUrl: string, payload: unknown): Promise<void> {
  const url = env.SLACK_HOOKS_ORIGIN ? webhookUrl.replace('https://hooks.slack.com', env.SLACK_HOOKS_ORIGIN) : webhookUrl;
  const res = await fetch(url, {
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

/** Looks up the project's webhook and posts the alert. Never throws: a Slack outage must not fail a comment. */
async function deliver(env: Env, alert: SlackCommentAlert): Promise<void> {
  try {
    const webhookUrl = await slackWebhookFor(env, alert.projectId);
    if (!webhookUrl) return;
    // The team's channel: the link lets them in under their own names, at the comment.
    const link = await teamPageLink(env, alert.projectId, `${alert.pageUrl}#${BRAND.slug}-${alert.number}`);
    await post(env, webhookUrl, { ...slackMessage(alert, env.DASHBOARD_URL, link), unfurl_links: false, unfurl_media: false });
  } catch (error) {
    console.error('[slack] alert failed', error);
  }
}

/**
 * Sends a new-comment alert to the project's Slack channel, if one is connected in the
 * project settings, without delaying the response.
 */
export function notifySlack(env: Env, alert: SlackCommentAlert): void {
  const sending = deliver(env, alert);
  env.waitUntil?.(sending);
}

/** Sends a test message, so people see right away whether the webhook works. Throws on failure. */
export async function sendSlackTest(env: Env, webhookUrl: string, projectName: string): Promise<void> {
  const name = escape(oneLine(projectName));
  await post(env, webhookUrl, {
    text: `${BRAND.name} is connected: new comments on ${oneLine(projectName)} will show up here.`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `:white_check_mark: *${BRAND.name} is connected.* New comments and replies on *${name}* will show up here.` } },
    ],
  });
}
