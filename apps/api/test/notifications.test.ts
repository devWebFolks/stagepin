import { beforeAll, describe, expect, it } from 'vitest';
import { dash, signIn } from './helpers';

// Project notification settings: Slack can only be connected with a Slack webhook that
// accepts a test message, and only by members of the project's workspace.

let owner: string;
let stranger: string;
let project: { id: string };
const path = () => `/projects/${project.id}/notifications`;

beforeAll(async () => {
  owner = await signIn('notify-owner@example.com', '203.0.113.80');
  stranger = await signIn('notify-stranger@example.com', '203.0.113.80');
  project = (await dash('POST', '/projects', owner, { name: 'Notify', allowedHosts: ['localhost'] })).body.project;
});

describe('project notifications', () => {
  it('starts with Slack disconnected', async () => {
    const res = await dash('GET', path(), owner);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ slack: { connected: false, hint: null, connectedAt: null, channel: null, team: null, oneClick: true } });
  });

  it('accepts only Slack Incoming Webhook URLs', async () => {
    for (const webhookUrl of ['https://example.com/hook', 'http://hooks.slack.com/services/T/B/x', 'https://hooks.slack.com.evil.dev/services/x']) {
      const res = await dash('POST', `${path()}/slack`, owner, { webhookUrl });
      expect(res.status).toBe(400);
    }
  });

  it('does not save a webhook Slack refuses', async () => {
    const res = await dash('POST', `${path()}/slack`, owner, { webhookUrl: 'https://hooks.slack.com/services/T000/B000/not-a-real-hook' });
    expect(res.status).toBe(400);
    expect((await dash('GET', path(), owner)).body.slack.connected).toBe(false);
  });

  it('cannot test a channel that is not connected; disconnecting is idempotent', async () => {
    expect((await dash('POST', `${path()}/slack/test`, owner)).status).toBe(400);
    const res = await dash('DELETE', `${path()}/slack`, owner);
    expect(res.status).toBe(200);
    expect(res.body.slack.connected).toBe(false);
  });

  it('is closed to other workspaces', async () => {
    expect((await dash('GET', path(), stranger)).status).toBe(403);
    expect((await dash('DELETE', `${path()}/slack`, stranger)).status).toBe(403);
  });
});
