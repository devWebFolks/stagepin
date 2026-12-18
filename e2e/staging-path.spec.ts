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

async function addHost(page: Page, value: string) {
  await page.getByLabel('Add a staging address').fill(value);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
}

test('a host with a path keeps the widget to that path and the pages under it', async () => {
  const page = await openSettings();
  // Pasted with a scheme and a trailing slash: kept as host plus path.
  await addHost(page, 'http://localhost/plain/');
  await expect(page.getByTestId('hosts')).toContainText('localhost/plain');
  await page.getByRole('button', { name: 'Remove localhost', exact: true }).click();
  await expect(page.getByTestId('hosts').getByText('localhost', { exact: true })).toHaveCount(0);

  const site = await member.newPage();
  await widgetSignIn(site, '/plain/');

  // Another site on the same host: nothing starts there.
  const other = await member.newPage();
  await other.goto('/spa/?stagepin=signin');
  await other.waitForLoadState('networkidle');
  await expect(widgetRoot(other)).toHaveCount(0);
  await expect(other.getByRole('button', { name: /Sign in to Stagepin|Continue as/ })).toHaveCount(0);

  // Back to the whole host for the specs that follow.
  await addHost(page, 'localhost');
  await page.getByRole('button', { name: 'Remove localhost/plain' }).click();
  await expect(page.getByTestId('hosts').getByText('localhost', { exact: true })).toBeVisible();
  await expect(page.getByTestId('hosts')).not.toContainText('localhost/plain');
  await Promise.all([page.close(), site.close(), other.close()]);
});
