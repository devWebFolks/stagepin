import { createServer, type Server } from 'node:http';
import { expect, test, type Page } from '@playwright/test';
import { DASHBOARD, signInDashboard } from './helpers';

// One-click "Connect Slack" in the browser, with a fake Slack on port 8798.

let server: Server;
let page: Page;
let site: string;

test.beforeAll(async ({ browser }) => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost:8798');
    if (url.pathname === '/authorize') {
      const back = (extra: string) => `${url.searchParams.get('redirect_uri')}?${extra}&state=${encodeURIComponent(url.searchParams.get('state')!)}`;
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<h1>Fake Slack</h1><a href="${back('code=good')}">Allow</a> <a href="${back('error=access_denied')}">Cancel</a>`);
    } else if (url.pathname === '/token') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          team: { name: 'WebFolks' },
          incoming_webhook: { url: 'https://hooks.slack.com/services/T1/B1/hook', channel: '#site-comments' },
        }),
      );
    } else {
      res.writeHead(200).end('ok');
    }
  });
  await new Promise<void>((resolve) => server.listen(8798, resolve));

  const context = await browser.newContext({ viewport: { width: 1440, height: 800 } });
  await signInDashboard(context, 'slack-e2e@example.com', '203.0.113.92');
  page = await context.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  site = await page.evaluate(async () => {
    const res = await fetch('http://localhost:8787/v1/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('stagepin:dashboard-session')}` },
      body: JSON.stringify({ name: 'Slack site', allowedHosts: ['localhost'] }),
    });
    return ((await res.json()) as { project: { id: string } }).project.id;
  });
});
test.afterAll(async () => {
  await page.context().close();
  // Browsers keep connections open; without this close() would wait for them.
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const shot = async (name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
};

test('email and trackers are announced, Slack connects by picking a channel', async () => {
  await page.goto(`${DASHBOARD}/projects/${site}/notifications`);
  await expect(page.getByText('Email notifications')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Task trackers' })).toBeVisible();
  // Email, Jira, Trello and Asana.
  await expect(page.getByText('Coming soon')).toHaveCount(4);
  await shot('notifications-off');

  // Cancelling on Slack's screen changes nothing.
  await page.getByRole('button', { name: 'Connect Slack' }).click();
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/projects/${site}/notifications`);

  await page.getByRole('button', { name: 'Connect Slack' }).click();
  await expect(page.getByRole('heading', { name: 'Fake Slack' })).toBeVisible();
  await page.getByRole('link', { name: 'Allow' }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/projects/${site}/notifications`);
  await expect(page.getByText('Alerts go to #site-comments in WebFolks')).toBeVisible();
  await expect(page.getByText('We said hello in #site-comments')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change channel' })).toBeVisible();
  await shot('notifications-on');

  // Coming back to the section shows what is known at once, while the server is still asked for news.
  const nav = page.getByRole('navigation', { name: 'Site' });
  await nav.getByRole('link', { name: 'Settings' }).click();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/projects/${site}/notifications*`, async (route) => {
    await held;
    await route.continue();
  });
  const news = page.waitForResponse((r) => r.url().includes(`/projects/${site}/notifications`));
  await nav.getByRole('link', { name: 'Notifications' }).click();
  await expect(page.getByText('Alerts go to #site-comments in WebFolks')).toBeVisible();
  release();
  expect((await news).ok()).toBe(true);
  await page.unroute(`**/projects/${site}/notifications*`);

  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot('notifications-phone');
});
