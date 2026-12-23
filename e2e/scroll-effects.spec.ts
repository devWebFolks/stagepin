import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { API, center, commentOn, DEV_EMAIL, hidePanel, openThread, pickMode, signInDashboard, widgetSignIn } from './helpers';

// Pins and screenshots on a page whose sections stick, slide over each other, are pinned by a
// script or go on moving after the scroll.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, '/scroll-effects/');
});

test.afterAll(() => member.close());

const scrollTo = (y: number) => page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
const pin = (n: number) => page.locator(`[data-pin-number="${n}"]`);
/** How far the pin's tip is from the middle of the element. */
const gap = async (p: Locator, target: Locator) => {
  const { x, y } = await center(target);
  const b = (await p.boundingBox())!;
  return Math.max(Math.abs(b.x - x), Math.abs(b.y + b.height - y));
};
const closeThread = async () => {
  await page.getByRole('button', { name: 'Close comment', exact: true }).click();
  await hidePanel(page);
};

let hero: number;

test('a pin on a sticky hero goes under the section that covers it, and comes back', async () => {
  hero = await commentOn(page, page.locator('.hero-text'), 'On the hero');
  await expect(pin(hero)).toBeVisible();
  await scrollTo(200);
  await expect(pin(hero)).toBeVisible();
  await scrollTo(850);
  await expect(pin(hero)).toBeHidden();
  await scrollTo(0);
  await expect(pin(hero)).toBeVisible();
});

test('a comment on a covered hero scrolls back to where the hero is seen', async () => {
  await scrollTo(3000);
  await expect(pin(hero)).toBeHidden();
  await openThread(page, hero);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(500);
  await expect(pin(hero)).toBeVisible();
  await closeThread();
});

test('a comment on a panel that moves sideways is found again, and the page is not shifted', async () => {
  await pickMode(page);
  // The second panel is in the middle of the pinned part.
  await scrollTo(2750);
  const two = page.locator('#two');
  await expect(two).toBeInViewport();
  const { box } = await center(two);
  await page.mouse.click(box.x + 30, box.y + 10);
  await page.getByRole('textbox', { name: 'Comment' }).fill('On the second panel');
  const created = page.waitForResponse((r) => r.url().endsWith('/v1/comments') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post' }).click();
  const { number } = (await (await created).json()).comment;
  await expect(pin(number)).toBeVisible();

  for (const away of [0, 3140, 5000]) {
    await scrollTo(away);
    await expect(pin(number)).not.toBeInViewport();
    await openThread(page, number);
    await expect(pin(number)).toBeInViewport();
    await expect.poll(() => page.evaluate(() => Math.abs(window.scrollY - 2750))).toBeLessThan(5);
    expect(await page.evaluate(() => document.querySelector('.pinned')!.scrollLeft)).toBe(0);
    await closeThread();
  }
});

test('a pin keeps to an element that goes on moving after the scroll', async () => {
  await scrollTo(5100);
  await page.waitForTimeout(1500);
  const late = page.locator('#late');
  const number = await commentOn(page, late, 'On the late one');
  await scrollTo(5300);
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(120);
    expect(await gap(pin(number), late)).toBeLessThan(6);
  }
});

test('the screenshot of a section over a sticky hero shows the section', async () => {
  await scrollTo(850);
  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  await pickMode(page);
  await page.mouse.click(900, 400);
  await page.getByRole('textbox', { name: 'Comment' }).fill('Over the hero');
  const created = page.waitForResponse((r) => r.url().endsWith('/v1/comments') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post' }).click();
  const { number } = (await (await created).json()).comment;
  await attached;
  const thread = await openThread(page, number);
  await thread.getByText('Details').click();
  const img = thread.getByRole('img', { name: 'Screenshot attached to the comment' });
  // Where the white heading of the hero would be, the section is one plain colour.
  const colours = await img.evaluate(async (el: HTMLImageElement) => {
    const bitmap = await createImageBitmap(await (await fetch(el.src)).blob());
    const ctx = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const k = bitmap.width / document.documentElement.clientWidth;
    const { data } = ctx.getImageData(60 * k, 210 * k, 500 * k, 130 * k);
    let least = 255;
    let most = 0;
    for (let i = 2; i < data.length; i += 4) {
      least = Math.min(least, data[i]!);
      most = Math.max(most, data[i]!);
    }
    return { least, most };
  });
  expect(colours.most - colours.least).toBeLessThan(6);
  await closeThread();
});
