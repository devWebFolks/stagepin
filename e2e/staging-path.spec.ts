import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { DASHBOARD, DEV_EMAIL, signInDashboard, widgetRoot, widgetSignIn } from './helpers';

// A staging site can be a host with a path (user.github.io/site-v2): the widget runs on that
// path and the pages under it, and stays off the host's other paths (user.github.io/site-v1).
// The fixture project lists the bare host; this spec narrows it to /plain and then restores it.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext();
  await signInDashboard(member, DEV_EMAIL);
});

test.afterAll(async () => {
  await member.close();
});

async function openSettings(): Promise<Page> {
  const page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('link', { name: 'Installation' }).click();
  return page;
}

async function changeHost(page: Page, from: string, to: string) {
  await page.getByRole('button', { name: `Change ${from}`, exact: true }).click();
  await page.getByLabel('URL address').fill(to);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
}

test('a host with a path keeps the widget to that path and the pages under it', async () => {
  const page = await openSettings();
  // Pasted with a scheme and a trailing slash: kept as host plus path.
  await changeHost(page, 'localhost', 'http://localhost/plain/');
  await expect(page.getByTestId('hosts')).toContainText('localhost/plain');
  await expect(page.getByTestId('hosts').getByText('localhost', { exact: true })).toHaveCount(0);

  // It is the page the site opens on, so its one picture for the site card is taken here.
  // A phone comes first, and its narrow picture is not wanted.
  const site = await member.newPage();
  await site.setViewportSize({ width: 390, height: 800 });
  let sent = 0;
  site.on('request', (r) => { if (r.url().includes('/site-preview')) sent++; });
  await widgetSignIn(site, '/plain/');
  await site.waitForTimeout(3000);
  expect(sent).toBe(0);
  await site.setViewportSize({ width: 1280, height: 800 });
  const picture = site.waitForResponse((r) => r.url().includes('/site-preview') && r.request().method() === 'POST', { timeout: 20_000 });
  await site.goto('/plain/');
  expect((await picture).status()).toBe(200);
  const sites = await member.newPage();
  await sites.goto(`${DASHBOARD}/projects`);
  await expect(sites.getByRole('article', { name: 'Plain fixture' }).locator('img')).toBeVisible();
  if (process.env.SHOTS) await sites.screenshot({ path: `${process.env.SHOTS}/site-card-hero.png` });
  await sites.close();

  // Another site on the same host: nothing starts there.
  const other = await member.newPage();
  await other.goto('/spa/?stagepin=signin');
  await other.waitForLoadState('networkidle');
  await expect(widgetRoot(other)).toHaveCount(0);
  await expect(other.getByRole('button', { name: /Sign in to bitmorepop|Continue as/ })).toHaveCount(0);

  // Back to the whole host for the specs that follow.
  await changeHost(page, 'localhost/plain', 'localhost');
  await expect(page.getByTestId('hosts').getByText('localhost', { exact: true })).toBeVisible();
  await expect(page.getByTestId('hosts')).not.toContainText('localhost/plain');
  await Promise.all([page.close(), site.close(), other.close()]);
});
