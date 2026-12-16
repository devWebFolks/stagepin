import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { browseMode, commentMode, commentsButton, DEV_EMAIL, showPanel, signInDashboard, widgetSignIn } from './helpers';

// The bar and the sidebar stand beside the page: whatever the page pins to its edges moves
// over, and everything is as it was once they are gone.

const PARTS = ['html', '.nav', '.promo', '.badge', '.hero', '.wide', '.chat', '.cookies', '.drawer'];
const BAR = 44;
const SIDEBAR = 300;

let member: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, '/layout/');
});

test.afterAll(async () => {
  await member.close();
});

type Box = { left: number; right: number; top: number; bottom: number };
const layout = () =>
  page.evaluate((parts) => {
    const boxes: Record<string, { left: number; right: number; top: number; bottom: number }> = {};
    for (const part of parts) {
      const r = document.querySelector(part)!.getBoundingClientRect();
      boxes[part] = { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
    }
    return boxes;
  }, PARTS) as Promise<Record<string, Box>>;
const styles = () => page.evaluate((parts) => [...parts, 'body'].map((p) => document.querySelector(p)!.getAttribute('style')), PARTS);

test('the page makes room for the bar and the sidebar and gets its own layout back', async () => {
  await browseMode(page);
  await page.waitForTimeout(600);
  const before = await layout();
  const ownStyles = await styles();

  await commentMode(page);
  await expect.poll(async () => (await layout())['.chat']!.bottom).toBe(before['.chat']!.bottom - BAR);
  await expect.poll(async () => (await layout())['.hero']!.bottom).toBe(before['.hero']!.bottom - BAR);
  expect((await layout())['.nav']).toEqual(before['.nav']);

  await showPanel(page);
  await expect.poll(async () => (await layout())['.nav']!.left).toBe(SIDEBAR);
  const docked = await layout();
  expect(docked['html']!.left).toBe(SIDEBAR);
  for (const part of ['.nav', '.promo', '.hero', '.wide', '.cookies']) {
    expect(docked[part]!.left, part).toBeGreaterThanOrEqual(SIDEBAR);
    expect(docked[part]!.right, part).toBeLessThanOrEqual(1280);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);

  await commentsButton(page).click();
  await expect.poll(async () => (await layout())['.nav']).toEqual(before['.nav']);
  await browseMode(page);
  await expect.poll(layout).toEqual(before);
  await expect.poll(styles).toEqual(ownStyles);
});

test('on a narrow window the sidebar lies over the page instead of squeezing it', async () => {
  await page.setViewportSize({ width: 768, height: 900 });
  await showPanel(page);
  await page.waitForTimeout(600);
  expect((await layout())['.nav']).toMatchObject({ left: 0, right: 768 });
});
