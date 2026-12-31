import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { browseMode, commentMode, commentOn, DASHBOARD, DEV_EMAIL, modeSwitch, showPanel, signInDashboard, STAGING, widgetSignIn, withoutHand } from './helpers';

// The responsive view: the page in a frame as wide as a phone or a tablet, with the bar and
// the sidebar outside it, and the pins and threads inside.

let member: BrowserContext;
let page: Page;
let desktop: number;
let mobile: number;

const view = () => page.getByRole('region', { name: 'Responsive view' });
const toggle = () => page.getByRole('button', { name: 'Responsive', exact: true });
const inside = () => page.frameLocator('iframe[name="stagepin-responsive"]');
const innerWidth = () => page.frame({ name: 'stagepin-responsive' })!.evaluate(() => window.innerWidth);
const card = (n: number) => page.getByRole('article', { name: `Comment ${n}`, exact: true });
const thread = (n: number) => inside().getByRole('dialog', { name: `Comment ${n} thread` });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, '/plain/');
  desktop = await commentOn(page, page.getByRole('button', { name: 'Get started' }), 'Left on the full width');
  await showPanel(page);
});

test.afterAll(() => member.close());

test('the page opens in a frame at the width of a phone, and one bar and one sidebar stay outside', async () => {
  await toggle().click();
  await expect(toggle()).toHaveAttribute('aria-pressed', 'true');
  await expect(inside().getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(innerWidth).toBe(375);
  await expect(inside().locator(`[data-pin-number="${desktop}"]`)).toBeVisible();
  await expect(inside().getByRole('toolbar', { name: 'Review' })).toHaveCount(0);
  await expect(inside().getByRole('complementary', { name: 'Comments' })).toHaveCount(0);
  await expect(page.locator(`[data-pin-number="${desktop}"]`)).toHaveCount(0);
  await expect(card(desktop)).toBeVisible();
  // The bar, the sidebar and the list of devices.
  expect(await withoutHand(page)).toEqual([]);
});

test('buttons, the list, the field, the keyboard and the edge change the width', async () => {
  await view().getByRole('button', { name: 'Tablet' }).click();
  await expect.poll(innerWidth).toBe(820);
  await expect(view().getByRole('button', { name: 'Tablet' })).toHaveAttribute('aria-pressed', 'true');
  await view().getByRole('combobox', { name: 'Device' }).selectOption('Pixel 9');
  await expect.poll(innerWidth).toBe(412);
  const field = view().getByRole('textbox', { name: 'Width in pixels' });
  await field.fill('500');
  await expect.poll(innerWidth).toBe(500);
  await field.fill('12');
  await field.press('Enter');
  await expect.poll(innerWidth).toBe(280);
  const edge = view().getByRole('separator', { name: 'Page width' });
  await edge.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(innerWidth).toBe(290);
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + 8, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 58, box.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect.poll(innerWidth).toBe(390);
  expect(Math.abs((await edge.boundingBox())!.x - box.x - 50)).toBeLessThanOrEqual(1);
  await view().getByRole('button', { name: 'Phone', exact: true }).click();
  await expect.poll(innerWidth).toBe(375);
});

test('a comment left in the frame shows up in the sidebar at once, with the width it was made at', async () => {
  const posted = page.waitForResponse((r) => /\/v1\/comments$/.test(r.url()) && r.request().method() === 'POST');
  const shot = page.waitForResponse((r) => /\/v1\/comments\//.test(r.url()) && r.request().method() === 'PATCH');
  await inside().getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
  const box = (await inside().getByRole('heading', { level: 1 }).boundingBox())!;
  await page.mouse.click(box.x + 40, box.y + 20);
  const field = inside().locator('.composer').getByRole('textbox', { name: 'Comment' });
  await expect(field).toBeFocused();
  await field.fill('cramped on a phone');
  await inside().locator('.composer').getByRole('button', { name: 'Post' }).click();
  const { comment } = await (await posted).json();
  mobile = comment.number;
  expect(comment.context.viewport.w).toBe(375);
  await expect(card(mobile)).toContainText('cramped on a phone', { timeout: 3000 });
  await expect(card(mobile).getByText('Mobile', { exact: true })).toBeVisible();
  expect((await (await shot).json()).comment.hasScreenshot).toBe(true);
});

test('the dashboard says at a glance that it is about the phone, in the list, on the board and in the sheet', async () => {
  const dash = await page.context().newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  const mark = (where: Locator) => where.getByText('Mobile', { exact: true });
  const row = dash.getByRole('row', { name: `Open comment ${mobile}`, exact: true });
  await expect(row).toContainText('Mobile · Chrome');
  if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/mobile-list.png` });
  await row.click();
  await expect(mark(dash.getByRole('dialog'))).toBeVisible();
  if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/mobile-sheet.png` });
  await dash.keyboard.press('Escape');
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click();
  await expect(mark(dash.getByRole('article', { name: `Open comment ${mobile}`, exact: true }))).toBeVisible();
  if (process.env.SHOTS) await dash.screenshot({ path: `${process.env.SHOTS}/mobile-board.png` });
  await dash.close();
});

test('a card opens its thread in the frame; replies and statuses reach the sidebar', async () => {
  await card(mobile).getByRole('button', { name: /^Show comment/ }).click();
  await expect(thread(mobile)).toBeVisible();
  await expect(card(mobile)).toHaveClass(/selected/);
  await expect(thread(mobile).getByText('Mobile', { exact: true })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mobile-mark.png` });
  await thread(mobile).getByRole('textbox').pressSequentially('ccc'); // typed, not the shortcut
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await thread(mobile).getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(card(mobile)).toContainText('1 reply', { timeout: 3000 });
  await card(mobile).hover();
  await card(mobile).getByRole('button', { name: `Resolve comment ${mobile}` }).click();
  await expect(thread(mobile)).toHaveCount(0);
  await expect(card(mobile).getByTitle('Resolved')).toBeVisible();
  await expect(inside().locator(`[data-pin-number="${mobile}"]`)).toHaveAccessibleName(/, resolved$/);
});

test('Browse in the frame: its links work, the sidebar follows, and a reload keeps the view', async () => {
  await browseMode(page);
  await expect(inside().locator(`[data-pin-number="${desktop}"]`)).toHaveCount(0);
  await inside().getByRole('link', { name: 'Pricing' }).first().click();
  await expect(inside().locator('body')).toContainText(/pricing/i);
  await expect.poll(() => page.frame({ name: 'stagepin-responsive' })!.url()).toContain('/plain/pricing.html');
  await showPanel(page);
  await expect(card(desktop)).toHaveCount(0);
  await page.reload();
  await expect(view()).toBeVisible();
  await expect.poll(() => page.frame({ name: 'stagepin-responsive' })?.url() ?? '').toContain('/plain/pricing.html');
  await expect.poll(innerWidth).toBe(375);
});

test('the shortcut works from inside the frame, and closing goes on from the page that was open there', async () => {
  await commentMode(page);
  await inside().locator('body').evaluate(() => window.focus());
  await page.keyboard.press('c');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('c');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await view().getByRole('button', { name: 'Close responsive view' }).click();
  await page.waitForURL(`${STAGING}/plain/pricing.html`);
  await expect(modeSwitch(page)).toBeVisible();
  await expect(view()).toHaveCount(0);
});

test('closing on the same page gives it back as it was', async () => {
  await page.goto('/plain/');
  await commentMode(page);
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => document.documentElement.getAttribute('style'));
  await toggle().click();
  await expect(inside().locator(`[data-pin-number="${desktop}"]`)).toBeVisible();
  expect(await page.locator('h1').first().evaluate((el) => el.closest('[inert]') !== null)).toBe(true);
  await toggle().click();
  await expect(view()).toHaveCount(0);
  await expect(page.locator(`[data-pin-number="${desktop}"]`)).toBeVisible();
  expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('style'))).toBe(before);
});

test('a page that refuses to be framed says so, with a way back', async () => {
  await page.route('**/plain/pricing.html', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'x-frame-options': 'DENY' } });
  });
  await toggle().click();
  await expect(inside().getByRole('heading', { level: 1 })).toBeVisible();
  await browseMode(page);
  await inside().getByRole('link', { name: 'Pricing' }).first().click();
  await expect(view().getByRole('alert')).toContainText('cannot be shown');
  await expect(view().getByRole('alert')).toContainText('X-Frame-Options header from DENY to SAMEORIGIN');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/framing-link.png` });
  await view().getByRole('button', { name: 'Back to the last page' }).click();
  await expect(inside().getByRole('heading', { level: 1 })).toBeVisible();
  await expect(view().getByRole('alert')).toHaveCount(0);
  await view().getByRole('button', { name: 'Close responsive view' }).click();
  await expect(view()).toHaveCount(0);
});

test('a site that forbids all frames says which header to change, right on opening', async () => {
  await page.goto('/plain/?no-frames');
  await commentMode(page);
  await toggle().click();
  await expect(view().getByRole('alert')).toContainText("Content-Security-Policy header from frame-ancestors 'none' to frame-ancestors 'self'");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/framing-open.png` });
  await view().getByRole('button', { name: 'Close', exact: true }).click();
  await expect(view()).toHaveCount(0);
});
