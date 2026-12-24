import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  browseMode, commentMode, commentOn, commentsButton, createReviewLink, DASHBOARD, DEV_EMAIL, hidePanel, joinAsGuest, openThread, pickFilter, showPanel, signInDashboard,
  STAGING, statusTab, widgetSignIn,
} from './helpers';

// What is new to a person carries a red dot, on the site and in the dashboard, until they open it.

let member: BrowserContext;
let guest: BrowserContext;
/** The guest's page, where the comments come from, and the member's, where they are news. */
let theirs: Page;
let site: Page;
let dash: Page;
let first: number;
let second: number;

test.describe.configure({ mode: 'serial' });

const card = (n: number) => site.getByRole('article', { name: `Comment ${n}`, exact: true });
const pin = (n: number) => site.locator(`[data-pin-number="${n}"]`);
const row = (n: number) => dash.getByRole('row', { name: `Open comment ${n}` });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
};

async function reply(page: Page, number: number, text: string) {
  const thread = await openThread(page, number);
  await thread.getByRole('textbox', { name: 'Reply' }).fill(text);
  await thread.getByRole('textbox', { name: 'Reply' }).press('ControlOrMeta+Enter');
  await expect(thread.locator('.reply').filter({ hasText: text })).toBeVisible();
  await page.keyboard.press('Escape');
}

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  site = await member.newPage();
  await widgetSignIn(site, '/plain/');
  // Other tests have left comments here: start with everything read.
  await showPanel(site);
  await site.getByRole('button', { name: /^Sort and filter/ }).click();
  const all = site.getByRole('menuitem', { name: 'Mark all as read' });
  if (await all.isVisible()) await Promise.all([site.waitForResponse((r) => r.url().includes('/comments/read')), all.click()]);
  else await site.keyboard.press('Escape');

  theirs = await guest.newPage();
  await theirs.goto(await createReviewLink(member, '/plain/'));
  await joinAsGuest(theirs, 'Nina News', 'nina@client.example');
  first = await commentOn(theirs, theirs.getByRole('button', { name: 'Get started' }), 'Unread: make it shorter');
  second = await commentOn(theirs, theirs.getByRole('button', { name: 'Book a demo' }), 'Unread: wrong colour');
  await site.goto('/plain/');
  await browseMode(site);
  dash = await member.newPage();
});

test.afterAll(async () => {
  await member.close();
  await guest.close();
});

test('the writer sees no dots on their own comments', async () => {
  await showPanel(theirs);
  await expect(theirs.getByRole('article', { name: `Comment ${first}`, exact: true })).toBeVisible();
  await expect(theirs.getByRole('article', { name: `Comment ${first}`, exact: true }).getByTitle('Unread')).toHaveCount(0);
});

test('the dashboard counts them on the site, marks them in the list and in the sidebar', async () => {
  await dash.goto(`${DASHBOARD}/projects`);
  await expect(dash.getByRole('article', { name: 'Plain fixture' })).toContainText('2 unread');
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' }).click();
  await expect(row(first).getByTitle('Unread')).toBeVisible();
  await expect(row(second).getByTitle('Unread')).toBeVisible();
  await expect(dash.getByRole('navigation', { name: 'Site' })).toContainText('2 unread');
  await shot(dash, 'dashboard-list');
});

test('the site shows a dot on the logo, the Comments button, the pin and the card, until the thread is opened', async () => {
  await expect(site.locator('.launch .new-dot')).toBeVisible();
  await shot(site, 'widget-closed');
  await commentMode(site);
  await expect(commentsButton(site)).toHaveAccessibleName('Comments, some unread');
  await expect(pin(first)).toHaveAccessibleName(/, unread$/);

  // Pointing at a pin says it is unread, and does not count as reading.
  await pin(first).hover();
  await expect(site.locator('.peek')).toContainText('Unread');
  await shot(site, 'widget-peek-unread');
  await site.mouse.move(5, 5);
  await showPanel(site);
  await expect(card(first).getByTitle('Unread')).toBeVisible();
  await shot(site, 'widget-unread');

  const saved = site.waitForResponse((r) => r.url().includes('/comments/read'));
  await openThread(site, first);
  await expect(card(first).getByTitle('Unread')).toHaveCount(0);
  expect((await saved).status()).toBe(200);
  await expect(card(second).getByTitle('Unread')).toBeVisible();
  await site.keyboard.press('Escape');
  await site.reload();
  await expect(card(second).getByTitle('Unread')).toBeVisible();
  await expect(card(first).getByTitle('Unread')).toHaveCount(0);
});

test('what was read on the site is read in the dashboard, and the other way round', async () => {
  await dash.reload();
  await expect(row(second).getByTitle('Unread')).toBeVisible();
  await expect(row(first).getByTitle('Unread')).toHaveCount(0);
  const saved = dash.waitForResponse((r) => r.url().endsWith('/comments/read'));
  await row(second).click();
  await expect(dash.getByRole('dialog', { name: `Comment #${second}` })).toContainText('Unread: wrong colour');
  expect((await saved).status()).toBe(200);
  await dash.keyboard.press('Escape');
  await expect(row(second).getByTitle('Unread')).toHaveCount(0);
  await expect(dash.getByRole('navigation', { name: 'Site' })).not.toContainText('unread');
  await site.reload();
  await expect(card(second)).toBeVisible();
  await expect(card(second).getByTitle('Unread')).toHaveCount(0);
  await expect(commentsButton(site)).toHaveAccessibleName('Comments');
});

test('a new reply makes a thread unread again, and opens a resolved one', async () => {
  const thread = await openThread(site, first);
  await thread.getByRole('button', { name: 'In work' }).click();
  await expect(thread).toContainText('In work by');
  await thread.getByRole('button', { name: 'Close comment' }).click();
  await card(second).hover();
  await card(second).getByRole('button', { name: `Resolve comment ${second}` }).click();
  await expect(card(second).getByTitle('Resolved')).toBeVisible();
  await expect(pin(second)).toHaveAccessibleName(/, resolved$/);
  await hidePanel(site);
  await pin(second).hover();
  await expect(site.locator('.peek')).toContainText('Resolved');
  await shot(site, 'widget-peek-resolved');
  await site.mouse.move(5, 5);
  await showPanel(site);

  await theirs.reload();
  await reply(theirs, first, 'And one more thing');
  // The field says what a reply does here, and the thread shows it at once.
  const settled = await openThread(theirs, second);
  await expect(settled.getByPlaceholder('Not fixed? Reply to reopen')).toBeVisible();
  await expect(settled).toContainText('Resolved by');
  await shot(theirs, 'widget-reply-reopens');
  await settled.getByRole('textbox', { name: 'Reply' }).fill('Not quite yet');
  await settled.getByRole('textbox', { name: 'Reply' }).press('ControlOrMeta+Enter');
  await expect(settled.getByRole('button', { name: 'Resolve', exact: true })).toBeVisible();
  await expect(settled).not.toContainText('Resolved by');
  await theirs.keyboard.press('Escape');

  await site.reload();
  await expect(card(first)).toContainText('1 reply · 1 new');
  await expect(pin(second)).toHaveAccessibleName(/, unread$/);
  await statusTab(site, 'Open').click();
  await expect(card(second)).toContainText('1 reply · 1 new');
  await shot(site, 'widget-reopened');
  await statusTab(site, 'All').click();
  await shot(site, 'widget-statuses');
  await hidePanel(site);
  await pin(first).hover();
  await expect(site.locator('.peek')).toContainText('Unread');
  await expect(site.locator('.peek')).toContainText('In work');
  await shot(site, 'widget-peek-work');
  await site.mouse.move(5, 5);
  await expect(site.locator('.peek')).toHaveCount(0);
  await dash.reload();
  await expect(row(first)).toContainText('1 reply · 1 new');
  await shot(dash, 'dashboard-statuses');
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click();
  await expect(dash.getByRole('article', { name: `Open comment ${first}, unread` })).toBeVisible();
  await shot(dash, 'dashboard-board');
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' }).click();
});

test('the sidebar leads to what is unread on other pages, and all can be marked as read', async () => {
  await site.goto('/plain/pricing.html');
  await showPanel(site);
  await expect(commentsButton(site)).toHaveAccessibleName('Comments, some unread');
  await site.getByRole('button', { name: '2 unread on other pages' }).click();
  await expect(card(first).getByTitle('Unread')).toBeVisible();
  await expect(statusTab(site, 'All')).toHaveAttribute('aria-pressed', 'true');

  const saved = site.waitForResponse((r) => r.url().includes('/comments/read'));
  await pickFilter(site, 'Mark all as read');
  await expect(card(first).getByTitle('Unread')).toHaveCount(0);
  await expect(commentsButton(site)).toHaveAccessibleName('Comments');
  expect((await saved).status()).toBe(200);
  await dash.reload();
  await expect(row(first)).toBeVisible();
  await expect(dash.getByTitle('Unread')).toHaveCount(0);
  await expect(dash.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0);
});

test('the unread can come first, and a card stays where it was while its thread is open', async () => {
  await reply(theirs, first, 'Up to the top');
  await site.goto(`${STAGING}/plain/`);
  await showPanel(site);
  await expect(card(first).getByTitle('Unread')).toBeVisible();
  const top = () => site.locator('.panel .card').evaluateAll((els) => els.slice(0, 2).map((el) => Number(el.getAttribute('data-comment-number'))));
  await expect.poll(top).toEqual([second, first]);
  await pickFilter(site, 'Unread first');
  await expect.poll(top).toEqual([first, second]);
  await site.getByRole('button', { name: /^Sort and filter/ }).click();
  await expect(site.getByRole('menuitemradio', { name: 'Unread first' })).toHaveAttribute('aria-checked', 'true');
  await shot(site, 'widget-unread-first');
  await site.keyboard.press('Escape');

  await openThread(site, first);
  await expect(card(first).getByTitle('Unread')).toHaveCount(0);
  expect(await top()).toEqual([first, second]);
  await site.keyboard.press('Escape');
  await expect.poll(top).toEqual([second, first]);
});

test('the frame of the responsive view and the sidebar beside it agree on what is read', async () => {
  await reply(theirs, first, 'Seen on a phone?');
  await site.goto(`${STAGING}/plain/`);
  await showPanel(site);
  await expect(card(first).getByTitle('Unread')).toBeVisible();
  await site.getByRole('button', { name: 'Responsive' }).click();
  const inside = site.frameLocator('iframe[name="stagepin-responsive"]');
  await expect(inside.locator(`[data-pin-number="${first}"]`)).toHaveAccessibleName(/, unread/);
  await card(first).getByRole('button', { name: /^Show comment/ }).click();
  await expect(inside.getByRole('dialog', { name: `Comment ${first} thread` })).toBeVisible();
  await expect(card(first).getByTitle('Unread')).toHaveCount(0, { timeout: 4000 });
});
