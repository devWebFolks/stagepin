import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { commentMode, commentOn, createReviewLink, DASHBOARD, DEV_EMAIL, openThread, showPanel, signInDashboard } from './helpers';

// The dashboard and the widget keep each other up to date without a reload: at once on
// coming back to the tab, and every 15 seconds while the page stays on screen.

let member: BrowserContext;
let reviewUrl: string;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  reviewUrl = await createReviewLink(member, '/plain/');
});

test.afterAll(async () => {
  await member.close();
});

/** Playwright's pages all count as visible and focused, so coming back is signalled by hand. */
async function comeBack(page: Page): Promise<void> {
  await page.waitForTimeout(1100);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

test('a comment appears in the open dashboard, and what the team does there appears on the site', async ({ browser }) => {
  test.setTimeout(90_000);
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const site = await guest.newPage();
  await site.goto(reviewUrl);
  await commentMode(site);

  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await expect(dash.getByRole('group', { name: 'Status' }).or(dash.getByText('No comments yet'))).toBeVisible();

  await site.getByRole('button', { name: 'Account: no name yet' }).click();
  await site.getByRole('menuitem', { name: 'Add name and email' }).click();
  const details = site.getByRole('dialog', { name: 'Your details' });
  await details.getByLabel('Your name').fill('Live Client');
  await details.getByLabel('Email').fill('live@client.example');
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(details).toHaveCount(0);
  const number = await commentOn(site, site.getByRole('button', { name: 'Get started' }), 'Live: shows up by itself');
  await expect(site.getByRole('textbox', { name: 'Comment' })).toHaveCount(0);

  // Back in the dashboard tab: the comment is there.
  await comeBack(dash);
  const row = dash.getByRole('row', { name: `Open comment ${number}` });
  await expect(row).toBeVisible({ timeout: 4000 });
  await row.click();
  const sheet = dash.getByRole('dialog', { name: `Comment #${number}` });
  await expect(sheet).toContainText('Live: shows up by itself');

  // A reply shows up in the open sheet, without anyone touching the dashboard.
  const thread = await openThread(site, number);
  await thread.getByRole('textbox', { name: 'Reply' }).fill('Live: one more thing');
  await thread.getByRole('textbox', { name: 'Reply' }).press('ControlOrMeta+Enter');
  await expect(thread).toContainText('Live: one more thing');
  await expect(sheet).toContainText('Live: one more thing', { timeout: 20_000 });

  // In review in the dashboard: the client's open thread says so and keeps a half-written reply.
  await thread.getByRole('textbox', { name: 'Reply' }).fill('Half a thought');
  await sheet.getByRole('button', { name: 'In review' }).click();
  await expect(sheet.getByRole('button', { name: 'Back to open' })).toBeVisible();
  await expect(thread).toContainText('In review by', { timeout: 20_000 });
  await expect(thread.getByRole('textbox', { name: 'Reply' })).toHaveValue('Half a thought');

  // Resolved there: gone from the client's list on coming back.
  await sheet.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(sheet.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await site.keyboard.press('Escape');
  await showPanel(site);
  await comeBack(site);
  await expect(site.getByRole('article', { name: `Comment ${number}`, exact: true })).toHaveCount(0, { timeout: 4000 });

  await guest.close();
  await dash.close();
});
