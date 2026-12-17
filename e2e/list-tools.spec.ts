import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { browseMode, commentOn, createReviewLink, DEV_EMAIL, hidePanel, openThread, pickFilter, showPanel, signInDashboard, widgetSignIn, joinAsGuest } from './helpers';

// The row above the sidebar's list: search, sorting with filters, and the way out.

let member: BrowserContext;
let page: Page;
let first: number;
let second: number;

const card = (n: number) => page.getByRole('article', { name: `Comment ${n}`, exact: true });
const search = () => page.getByRole('searchbox', { name: 'Search comments' });
const numbers = async () => page.locator('.panel .card').evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-comment-number'))));

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  page = await member.newPage();
  await signInDashboard(member, DEV_EMAIL);
  await widgetSignIn(page, '/plain/');
  const target = page.getByRole('button', { name: 'Get started' });
  first = await commentOn(page, target, 'Zebra stripes on the button');
  second = await commentOn(page, target, 'Giraffe instead of a zebra');
  await showPanel(page);
});

test.afterAll(() => member.close());

test('the title and the way out stand above search, in a sidebar 240 px wide', async () => {
  const sidebar = page.getByRole('complementary', { name: 'Comments' });
  const title = await sidebar.getByRole('heading', { name: 'Comments' }).boundingBox();
  const close = await sidebar.getByRole('button', { name: 'Close comments panel' }).boundingBox();
  const field = await search().boundingBox();
  expect((await sidebar.boundingBox())!.width).toBe(240);
  expect(title!.y + title!.height).toBeLessThan(field!.y);
  expect(close!.y + close!.height).toBeLessThan(field!.y);
});

test('the number of all comments stands by the title and nowhere on the bar or the pill', async () => {
  const count = page.getByRole('complementary', { name: 'Comments' }).getByTitle('in total on this page');
  const bar = page.getByRole('toolbar', { name: 'Stagepin' });
  const total = (await numbers()).length;
  await expect(count).toHaveText(String(total));
  // Neither search nor a status takes anything off it.
  await search().fill('zebra stripes');
  await expect.poll(numbers).toEqual([first]);
  await expect(count).toHaveText(String(total));
  await search().fill('');
  await card(first).hover();
  await card(first).getByRole('button', { name: `Resolve comment ${first}` }).click();
  await expect(card(first)).toHaveCount(0);
  await expect(count).toHaveText(String(total));
  await pickFilter(page, 'Show resolved comments');
  const thread = await openThread(page, first);
  await thread.getByRole('button', { name: 'Reopen' }).click();
  await page.keyboard.press('Escape');
  await pickFilter(page, 'Show resolved comments');
  await expect.poll(numbers).toHaveLength(total);

  await expect(bar).not.toContainText(/\d/);
  await browseMode(page);
  await expect(bar).not.toContainText(/\d/);
  await showPanel(page);
});

test('the newest comment is first, and the order can be turned round', async () => {
  const newest = await numbers();
  expect(newest[0]).toBe(second);
  expect(newest).toEqual([...newest].sort((a, b) => b - a));
  await pickFilter(page, 'Oldest first');
  await expect.poll(numbers).toEqual([...newest].reverse());
  await pickFilter(page, 'Newest first');
  await expect.poll(numbers).toEqual(newest);
});

test('search narrows the list as you type; Esc empties it and then closes the sidebar', async () => {
  await search().fill('ZEBRA');
  await expect.poll(numbers).toEqual([second, first]);
  await search().fill('zebra stripes');
  await expect.poll(numbers).toEqual([first]);
  await search().fill('no such thing');
  await expect(page.getByRole('status').filter({ hasText: 'Nothing found for “no such thing” on this page.' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search()).toBeFocused();
  await expect(card(first)).toBeVisible();

  await search().fill('c'); // typed, not the shortcut that leaves Comment mode
  await expect(search()).toHaveValue('c');
  await page.keyboard.press('Escape');
  await expect(search()).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Comments' })).toHaveCount(0);
});

test('the menu adds resolved comments, keeps your threads and opens up the whole site', async ({ browser }) => {
  await showPanel(page);
  await card(first).hover();
  await card(first).getByRole('button', { name: `Resolve comment ${first}` }).click();
  await expect(card(first)).toHaveCount(0);
  await pickFilter(page, 'Show resolved comments');
  await expect(card(first).getByTitle('Resolved')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sort and filter, changed' })).toBeVisible();
  await pickFilter(page, 'Show resolved comments');
  await expect(card(first)).toHaveCount(0);

  // The menu works from the keyboard, and Esc closes only the menu.
  const button = page.getByRole('button', { name: 'Sort and filter' });
  await button.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Sort and filter' });
  await expect(menu.getByRole('menuitemradio', { name: 'Newest first' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitemradio', { name: 'Oldest first' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();

  // A client who has written nothing here has no threads, on this page or any other.
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const site = await guest.newPage();
  await site.goto(await createReviewLink(member, '/plain/'));
  await joinAsGuest(site, 'Quiet Guest', 'quiet@client.example');
  await showPanel(site);
  await expect(site.getByRole('article', { name: `Comment ${second}`, exact: true })).toBeVisible();
  await pickFilter(site, 'Only your threads');
  await expect(site.getByText('No threads with you on this page.')).toBeVisible();
  await site.getByRole('button', { name: 'Look on all pages' }).click();
  await expect(site.getByText('No threads with you.')).toBeVisible();
  await guest.close();

  await page.goto('/plain/pricing.html');
  await showPanel(page);
  await expect(card(second)).toHaveCount(0);
  await pickFilter(page, 'Only current page');
  await expect(card(second)).toBeVisible();
  await hidePanel(page);
});
