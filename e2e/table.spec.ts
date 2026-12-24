import { expect, test, type BrowserContext } from '@playwright/test';
import { commentMode, commentOn, commentsButton, createReviewLink, DASHBOARD, DEV_EMAIL, openThread, pickFilter, signInDashboard, STAGING, widgetSignIn, joinAsGuest } from './helpers';

// The dashboard's table of comments: the side sheet, changes to several at once, filters.
// The team and its clients see one list, resolved comments included.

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

test('the dashboard reads a comment in a sheet, changes several at once and links to resolved ones', async () => {
  const site = await member.newPage();
  await widgetSignIn(site, '/plain/');
  kept = await commentOn(site, site.getByRole('button', { name: 'Get started' }), 'Table: still open', { screenshot: true });
  done = await commentOn(site, site.getByRole('button', { name: 'Book a demo' }), 'Table: settled');
  const thread = await openThread(site, done);
  await thread.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(thread).toHaveCount(0);

  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();

  // The sheet: whole text, screenshot, and the way to the pin on the site.
  await dash.getByRole('row', { name: `Open comment ${kept}` }).click();
  const sheet = dash.getByRole('dialog', { name: `Comment #${kept}` });
  await expect(sheet).toContainText('Table: still open');
  await expect(sheet.getByRole('img', { name: `Image 1 attached to comment ${kept}` })).toBeVisible();
  // The automatic screenshot stands apart, under the environment.
  await expect(sheet.getByRole('definition').getByRole('img', { name: `Screenshot attached to comment ${kept}` })).toBeVisible();
  // The added image opens full size in a popup that closes back to the sheet.
  await sheet.getByRole('button', { name: 'Open image 1' }).click();
  const lightbox = dash.getByRole('dialog', { name: `Image 1 attached to comment ${kept}` });
  await expect(lightbox.getByRole('img')).toBeVisible();
  await expect(lightbox.getByRole('link', { name: 'Open in new tab' })).toBeVisible();
  await dash.keyboard.press('Escape');
  await expect(lightbox).toBeHidden();
  await expect(sheet).toBeVisible();
  // Through the site's link, so that the team is not asked who they are.
  const open = new URL((await sheet.getByRole('link', { name: 'Open on page' }).getAttribute('href'))!);
  expect(open.origin).toBe(DASHBOARD);
  expect(open.searchParams.get('review')).toBeTruthy();
  expect(open.searchParams.get('to')).toBe(`${STAGING}/plain/#stagepin-${kept}`);
  // An Esc within the moment the popup takes to go is not for the sheet yet.
  await expect(async () => {
    await dash.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0, { timeout: 1000 });
  }).toPass();

  // Several at once, with a way back.
  const status = (name: string) => dash.getByRole('group', { name: 'Status' }).getByRole('button', { name });
  await status('Open').click();
  const list = dash.getByRole('row', { name: /Open comment/ });
  await expect(list.first()).toBeVisible();
  const total = await list.count();
  await dash.getByRole('checkbox', { name: 'Select all comments' }).check();
  await dash.getByRole('toolbar', { name: 'Selected comments' }).getByRole('button', { name: `Resolve ${total}` }).click();
  await expect(dash.getByText('No open comments')).toBeVisible();
  await expect(dash.getByRole('toolbar', { name: 'Selected comments' })).toHaveCount(0);
  await dash.getByRole('button', { name: 'Undo' }).click();
  await expect(list).toHaveCount(total);

  // Deleting several asks once, with the number. Not confirmed here: other tests need them.
  await dash.getByRole('checkbox', { name: 'Select all comments' }).check();
  await dash.getByRole('toolbar', { name: 'Selected comments' }).getByRole('button', { name: `Delete ${total}` }).click();
  const confirm = dash.getByRole('alertdialog', { name: total === 1 ? `Delete comment #${kept}?` : `Delete ${total} comments?` });
  await expect(confirm).toContainText('This cannot be undone');
  await dash.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(list).toHaveCount(total);
  await dash.getByRole('button', { name: 'Clear selection' }).click();

  // Filters stay in the address.
  await status('Resolved').click();
  await expect(dash).toHaveURL(/[?&]status=resolved/);
  await dash.reload();
  await expect(status('Resolved')).toHaveAttribute('aria-pressed', 'true');

  // The link of a resolved comment opens it on the site, ready to be answered or reopened.
  await dash.getByRole('row', { name: `Open comment ${done}` }).click();
  const href = await dash.getByRole('dialog', { name: `Comment #${done}` }).getByRole('link', { name: 'Open on page' }).getAttribute('href');
  expect(new URL(href!).searchParams.get('to')).toBe(`${STAGING}/plain/#stagepin-${done}`);
  await site.goto('about:blank');
  await site.goto(href ?? '');
  const settled = site.getByRole('dialog', { name: `Comment ${done} thread` });
  await expect(settled).toBeVisible();
  await expect(settled.getByRole('textbox', { name: `Reply to comment ${done}` })).toBeVisible();
  await expect(settled.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await site.close();
  await dash.close();
});

test('a guest sees the pins of open and of resolved comments, and can hide the resolved ones', async ({ browser }) => {
  const reviewUrl = await createReviewLink(member, '/plain/');
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await guest.newPage();
  await page.goto(reviewUrl);
  await joinAsGuest(page, 'Table Guest', 'table@client.example');
  await expect(page.locator(`[data-pin-number="${kept}"]`)).toBeVisible();
  const settled = page.locator(`[data-pin-number="${done}"]`);
  await expect(settled).toBeVisible();
  await expect(settled).toHaveAccessibleName(/, resolved$/);
  await commentsButton(page).click();
  await pickFilter(page, 'Resolved pins on the page');
  await expect(settled).toHaveCount(0);
  await expect(page.locator(`[data-comment-number="${done}"]`)).toBeVisible(); // still in the list
  // Kept in this browser.
  await page.reload();
  await expect(page.locator(`[data-pin-number="${kept}"]`)).toBeVisible();
  await expect(settled).toHaveCount(0);
  await guest.close();
});

test('search finds comments by text, person or page, and a page name narrows the list to that page', async () => {
  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' }).click();
  await expect(dash.getByRole('row', { name: `Open comment ${kept}` })).toBeVisible();
  // The old dropdowns are gone.
  await expect(dash.getByRole('combobox', { name: 'Author' })).toHaveCount(0);

  const search = dash.getByRole('searchbox', { name: 'Search comments' });
  await search.fill('still open');
  await expect(dash.getByRole('row', { name: `Open comment ${kept}` })).toBeVisible();
  await expect(dash).toHaveURL(/q=still\+open/);
  await search.fill('no such words anywhere');
  await expect(dash.getByText('No comments match these filters')).toBeVisible();
  await dash.getByRole('button', { name: 'Clear filters' }).click();
  await expect(search).toHaveValue('');

  // Clicking a page name keeps only that page, until its chip is closed.
  const row = dash.getByRole('row', { name: `Open comment ${kept}` });
  await row.getByRole('button', { name: '/plain' }).click();
  await expect(dash.getByRole('dialog')).toHaveCount(0);
  await expect(dash.getByText('Page:')).toBeVisible();
  await expect(dash).toHaveURL(/page=%2Fplain(&|$)/);
  await dash.getByRole('button', { name: /^Show all pages/ }).click();
  await expect(dash.getByText('Page:')).toHaveCount(0);
  await dash.close();
});
