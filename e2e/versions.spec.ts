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
  // A step that gets stuck says so itself, before the whole test times out.
  member.setDefaultTimeout(8000);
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

  // The sheet: whole text, screenshot, and the way to the pin on the site.
  await dash.getByRole('row', { name: `Open comment ${kept}` }).click();
  const sheet = dash.getByRole('dialog', { name: `Comment #${kept}` });
  await expect(sheet).toContainText('Versions: still open');
  await expect(sheet.getByRole('img', { name: `Screenshot attached to comment ${kept}` })).toBeVisible();
  // The screenshot opens full size in a popup that closes back to the sheet.
  await sheet.getByRole('button', { name: 'Open screenshot' }).click();
  const lightbox = dash.getByRole('dialog', { name: `Screenshot attached to comment ${kept}` });
  await expect(lightbox.getByRole('img')).toBeVisible();
  await expect(lightbox.getByRole('link', { name: 'Open in new tab' })).toBeVisible();
  await dash.keyboard.press('Escape');
  await expect(lightbox).toBeHidden();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Open on page' })).toHaveAttribute('href', `${STAGING}/plain/#stagepin-${kept}`);
  await dash.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  // Several at once, with a way back.
  const list = dash.getByRole('row', { name: /Open comment/ });
  await expect(list.first()).toBeVisible();
  const total = await list.count();
  await dash.getByRole('checkbox', { name: 'Select all comments' }).check();
  await dash.getByRole('toolbar', { name: 'Selected comments' }).getByRole('button', { name: `Resolve ${total}` }).click();
  await expect(dash.getByText('No open comments here')).toBeVisible();
  await expect(dash.getByRole('toolbar', { name: 'Selected comments' })).toHaveCount(0);
  await dash.getByRole('button', { name: 'Undo' }).click();
  await expect(list).toHaveCount(total);

  // Filters stay in the address.
  const status = (name: string) => dash.getByRole('group', { name: 'Status' }).getByRole('button', { name });
  await status('Resolved').click();
  await expect(dash).toHaveURL(/[?&]status=resolved/);
  await dash.reload();
  await expect(status('Resolved')).toHaveAttribute('aria-pressed', 'true');
  await expect(dash.getByRole('row', { name: `Open comment ${done}` })).toBeVisible();
  await status('Open').click();

  // A new round takes the open thread and leaves the resolved one behind.
  await dash.getByRole('button', { name: 'Round: Round 1' }).click();
  await dash.getByRole('menuitem', { name: 'Start next round…' }).click();
  const dialog = dash.getByRole('dialog', { name: 'Start the next round' });
  await expect(dialog).toContainText('to Round 2');
  await dialog.getByRole('button', { name: 'Start Round 2' }).click();
  await expect(dash.getByText('Round 2 started')).toBeVisible();
  await expect(dash.getByRole('button', { name: 'Round: Round 2' })).toBeVisible();
  await expect(dash.getByRole('row', { name: `Open comment ${kept}` })).toBeVisible();
  await expect(dash.getByRole('row', { name: `Open comment ${done}` })).toHaveCount(0);

  await dash.getByRole('button', { name: 'Round: Round 2' }).click();
  await dash.getByRole('menuitemradio', { name: /Round 1/ }).click();
  await status('Resolved').click();
  await dash.getByRole('row', { name: `Open comment ${done}` }).click();
  const oldSheet = dash.getByRole('dialog', { name: `Comment #${done}` });
  await expect(oldSheet).toContainText('Round 1');
  const href = await oldSheet.getByRole('link', { name: 'Open on page' }).getAttribute('href');
  expect(new URL(href ?? '').searchParams.get('stagepin-version')).toBe('1');

  // The widget opens the earlier version read only, on that comment.
  await site.goto(href ?? '');
  await expect(site.getByRole('status').filter({ hasText: 'Viewing Round 1, read only' })).toBeVisible();
  const oldThread = site.getByRole('dialog', { name: `Comment ${done} thread` });
  await expect(oldThread).toBeVisible();
  await expect(oldThread.getByRole('textbox', { name: `Reply to comment ${done}` })).toHaveCount(0);
  await expect(oldThread.getByRole('button', { name: 'Reopen' })).toHaveCount(0);
  expect(new URL(site.url()).searchParams.get('stagepin-version')).toBeNull();

  await site.getByRole('button', { name: 'Back to current' }).click();
  await expect(site.locator(`[data-pin-number="${kept}"]`)).toBeVisible();
  await expect(site.locator(`[data-pin-number="${done}"]`)).toHaveCount(0);
  await expect(site.getByRole('combobox', { name: 'Round' })).toHaveValue('2');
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
  await expect(page.getByRole('combobox', { name: 'Round' })).toHaveCount(0);
  await guest.close();
});

test('a client approves the round, the team sees it and opens the report', async ({ browser }) => {
  const reviewUrl = await createReviewLink(member, '/plain/');
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await guest.newPage();
  await page.goto(reviewUrl);

  const toolbar = page.getByRole('toolbar', { name: 'Stagepin' });
  await toolbar.getByRole('button', { name: 'Approve round' }).click();
  const ask = page.getByRole('dialog', { name: 'Approve Round 2?' });
  await expect(ask).toContainText(/still open/);
  const confirm = ask.getByRole('button', { name: 'Approve', exact: true });
  await expect(confirm).toBeDisabled();
  // Typing a "c" into the name must not reach the Comment mode shortcut.
  await ask.getByRole('textbox', { name: 'Your name' }).pressSequentially('Cecilia Client');
  await confirm.click();

  const record = page.getByRole('dialog', { name: 'You approved Round 2' });
  await expect(record).toBeVisible();
  await record.getByRole('button', { name: 'Done' }).click();
  await expect(record).toHaveCount(0);
  await page.reload();
  await expect(toolbar.getByRole('button', { name: 'Approved' })).toBeVisible();

  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await expect(dash.getByRole('note')).toContainText('Cecilia Client approved Round 2');
  await dash.getByRole('link', { name: 'Round report' }).click();
  await expect(dash.getByRole('heading', { name: 'Round 2 report' })).toBeVisible();
  await expect(dash.getByRole('note')).toContainText('Cecilia Client approved Round 2');
  await expect(dash.getByText('Versions: still open')).toBeVisible();

  // The earlier round has its own report, with what was settled in it.
  await dash.goto(`${dash.url().replace(/\/rounds\/2$/, '/rounds/1')}`);
  await expect(dash.getByRole('row', { name: /Versions: settled/ })).toBeVisible();
  await expect(dash.getByText('No client has approved this round.')).toBeVisible();

  // Taking the approval back removes it for the team as well.
  await page.setViewportSize({ width: 375, height: 700 });
  await toolbar.getByRole('button', { name: 'Approved' }).click();
  await record.getByRole('button', { name: 'Withdraw approval' }).click();
  await expect(ask).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toolbar.getByRole('button', { name: 'Approve round' })).toBeVisible();
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await expect(dash.getByRole('row', { name: `Open comment ${kept}` })).toBeVisible();
  await expect(dash.getByRole('note')).toHaveCount(0);

  await dash.close();
  await guest.close();
});
