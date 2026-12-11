import { expect, test, type BrowserContext } from '@playwright/test';
import { commentMode, commentOn, createReviewLink, DASHBOARD, DEV_EMAIL, openThread, signInDashboard, STAGING, widgetSignIn } from './helpers';

// Versions are review rounds. The dashboard reads a comment in a side sheet and starts a
// new version; unresolved threads move into it, resolved ones stay in the earlier version,
// which the team opens read only and guests never see.
// This file runs last: it starts a new version of the shared Plain fixture project.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let kept = 0;
let done = 0;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
});

test.afterAll(async () => {
  await member.close();
});

test('the dashboard reads a comment in a sheet and starts a new version that keeps the open threads', async () => {
  const site = await member.newPage();
  await widgetSignIn(site, '/plain/');
  kept = await commentOn(site, site.getByRole('button', { name: 'Get started' }), 'Versions: still open', { screenshot: true });
  done = await commentOn(site, site.getByRole('button', { name: 'Book a demo' }), 'Versions: settled');
  const thread = await openThread(site, done);
  await thread.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(thread).toHaveCount(0);

  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await dash.getByRole('tab', { name: 'Comments' }).click();

  // The sheet: whole text, screenshot, and the way to the pin on the site.
  await dash.getByRole('row', { name: `Open comment ${kept}` }).click();
  const sheet = dash.getByRole('dialog', { name: `Comment #${kept}` });
  await expect(sheet).toContainText('Versions: still open');
  await expect(sheet.getByRole('img', { name: `Screenshot attached to comment ${kept}` })).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Open on page' })).toHaveAttribute('href', `${STAGING}/plain/#stagepin-${kept}`);
  await dash.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  // A new version takes the open thread and leaves the resolved one behind.
  await dash.getByRole('button', { name: 'New version' }).click();
  const dialog = dash.getByRole('dialog', { name: 'Start a new version' });
  await dialog.getByRole('textbox', { name: /Name/ }).fill('Round 2');
  await dialog.getByRole('button', { name: 'Start Round 2' }).click();
  await expect(dash.getByText('Round 2 started')).toBeVisible();
  await expect(dash.getByRole('combobox', { name: 'Version' })).toContainText('Round 2 (current)');
  await expect(dash.getByRole('row', { name: `Open comment ${kept}` })).toBeVisible();
  await expect(dash.getByRole('row', { name: `Open comment ${done}` })).toHaveCount(0);

  await dash.getByRole('combobox', { name: 'Version' }).click();
  await dash.getByRole('option', { name: 'Version 1' }).click();
  await dash.getByRole('row', { name: `Open comment ${done}` }).click();
  const oldSheet = dash.getByRole('dialog', { name: `Comment #${done}` });
  await expect(oldSheet).toContainText('Version 1');
  const href = await oldSheet.getByRole('link', { name: 'Open on page' }).getAttribute('href');
  expect(new URL(href ?? '').searchParams.get('stagepin-version')).toBe('1');

  // The widget opens the earlier version read only, on that comment.
  await site.goto(href ?? '');
  await expect(site.getByRole('status').filter({ hasText: 'Viewing Version 1, read only' })).toBeVisible();
  const oldThread = site.getByRole('dialog', { name: `Comment ${done} thread` });
  await expect(oldThread).toBeVisible();
  await expect(oldThread.getByRole('textbox', { name: `Reply to comment ${done}` })).toHaveCount(0);
  await expect(oldThread.getByRole('button', { name: 'Reopen' })).toHaveCount(0);
  expect(new URL(site.url()).searchParams.get('stagepin-version')).toBeNull();

  await site.getByRole('button', { name: 'Back to current' }).click();
  await expect(site.locator(`[data-pin-number="${kept}"]`)).toBeVisible();
  await expect(site.locator(`[data-pin-number="${done}"]`)).toHaveCount(0);
  await expect(site.getByRole('combobox', { name: 'Version' })).toHaveValue('2');
  await site.close();
  await dash.close();
});

test('a guest sees only the current version', async ({ browser }) => {
  const reviewUrl = await createReviewLink(member, '/plain/');
  const guest = await browser.newContext();
  const page = await guest.newPage();
  await page.goto(reviewUrl);
  await commentMode(page);
  await expect(page.locator(`[data-pin-number="${kept}"]`)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Version' })).toHaveCount(0);
  await guest.close();
});
