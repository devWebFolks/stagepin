import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dash, DASHBOARD, signIn } from './helpers';

// One-click "Connect Slack" against a fake Slack on port 8798 (see scripts/e2e-serve.mjs).
const HOOK = 'https://hooks.slack.com/services/T1/B1/secrethook';

let server: Server;
/** Messages the fake Slack received on webhooks. */
const posted: { path: string; text: string }[] = [];

let owner: string;
let stranger: string;
let project: { id: string };
let other: { id: string };
const base = (id = project.id) => `/projects/${id}/notifications/slack`;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (req.url?.startsWith('/services/')) {
        posted.push({ path: req.url, text: (JSON.parse(body) as { text: string }).text });
        res.writeHead(200).end('ok');
        return;
      }
      const form = new URLSearchParams(body);
      const code = form.get('code');
      const okClient =
        form.get('client_id') === 'test-slack-client' &&
        form.get('client_secret') === 'test-slack-secret' &&
        form.get('redirect_uri') === `${DASHBOARD}/slack/callback`;
      const url = code === 'good' ? HOOK : code === 'odd-host' ? 'https://evil.example/services/x' : null;
      const answer =
        okClient && url
          ? { ok: true, access_token: 'xoxb-secret', team: { name: 'Acme' }, incoming_webhook: { url, channel: '#design' } }
          : { ok: false, error: 'invalid_code' };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((resolve) => server.listen(8798, resolve));
  owner = await signIn('slack-owner@example.com', '203.0.113.91');
  stranger = await signIn('slack-stranger@example.com', '203.0.113.91');
  project = (await dash('POST', '/projects', owner, { name: 'Slacked', allowedHosts: ['localhost'] })).body.project;
  other = (await dash('POST', '/projects', stranger, { name: 'Other', allowedHosts: ['localhost'] })).body.project;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** Starts connecting and returns the state Slack would hand back. */
async function start(session = owner, id = project.id): Promise<string> {
  const res = await dash('POST', `${base(id)}/authorize`, session);
  expect(res.status).toBe(200);
  return new URL(res.body.url).searchParams.get('state')!;
}

describe('one-click Slack', () => {
  it('sends the browser to Slack, asking only for a channel to post to', async () => {
    const url = new URL((await dash('POST', `${base()}/authorize`, owner)).body.url);
    expect(url.origin + url.pathname).toBe('http://localhost:8798/authorize');
    expect(url.searchParams.get('client_id')).toBe('test-slack-client');
    expect(url.searchParams.get('scope')).toBe('incoming-webhook');
    expect(url.searchParams.get('redirect_uri')).toBe(`${DASHBOARD}/slack/callback`);
  });

  it('is for the owner of the site only', async () => {
    expect((await dash('POST', `${base()}/authorize`, stranger)).status).toBe(403);
    expect((await dash('POST', `${base()}/authorize`, undefined)).status).toBe(401);
  });

  it('refuses a state of another person, another site or a forged one', async () => {
    const theirs = await start(stranger, other.id);
    for (const state of [theirs, 'a.b.c']) {
      expect((await dash('POST', `${base()}/oauth`, owner, { code: 'good', state })).status).toBe(400);
    }
    // Somebody else opening the owner's answer cannot use it for their own site either.
    expect((await dash('POST', `${base(other.id)}/oauth`, stranger, { code: 'good', state: await start() })).status).toBe(400);
    expect(posted).toEqual([]);
  });

  it('saves nothing when Slack refuses the code or returns a strange address', async () => {
    for (const code of ['bad', 'odd-host']) {
      expect((await dash('POST', `${base()}/oauth`, owner, { code, state: await start() })).status).toBe(400);
    }
    expect((await dash('GET', `/projects/${project.id}/notifications`, owner)).body.slack.connected).toBe(false);
  });

  it('connects the picked channel, says hello there and never shows the secrets', async () => {
    const res = await dash('POST', `${base()}/oauth`, owner, { code: 'good', state: await start() });
    expect(res.status).toBe(200);
    expect(res.body.slack).toMatchObject({ connected: true, channel: '#design', team: 'Acme', oneClick: true });
    expect(JSON.stringify(res.body)).not.toMatch(/xoxb|hooks\.slack\.com/);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ path: '/services/T1/B1/secrethook' });
    expect((await dash('POST', `${base()}/test`, owner)).status).toBe(204);
    expect(posted).toHaveLength(2);
  });
});
