import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { commentMode, DEV_EMAIL, pickMode, signInDashboard, widgetSignIn } from './helpers';

// A click in Comment mode marks the spot at once, and the form stands beside the mark.

let member: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, '/plain/');
});

test.afterAll(() => member.close());

const draft = () => page.locator('.pin.draft');
/** The bubble's sharp corner, which sits on the commented spot. */
const tip = async (selector: string) => {
  const b = (await page.locator(selector).boundingBox())!;
  return { x: Math.round(b.x), y: Math.round(b.y + b.height) };
};
const apart = async () => {
  const a = (await draft().boundingBox())!;
  const b = (await page.locator('.composer').boundingBox())!;
  return a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
};

test('the spot is marked on the click, follows the page and becomes the pin', async () => {
  await pickMode(page);
  await page.mouse.click(500, 300);
  await expect(draft()).toBeVisible();
  // It grows in place: its tip is on the spot from the first frame.
  const start = await draft().evaluate((el) => {
    const [drop] = el.getAnimations();
    drop!.pause();
    drop!.currentTime = 0;
    const { left, bottom } = el.getBoundingClientRect();
    drop!.play();
    return { x: Math.round(left), y: Math.round(bottom) };
  });
  expect(start).toEqual({ x: 500, y: 300 });
  await expect.poll(() => tip('.pin.draft')).toEqual({ x: 500, y: 300 });
  expect(await apart()).toBe(true);

  await page.evaluate(() => window.scrollBy({ top: 60, behavior: 'instant' }));
  await expect.poll(() => tip('.pin.draft')).toEqual({ x: 500, y: 240 });
  expect(await apart()).toBe(true);

  // Cancelled: nothing is left behind.
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(draft()).toHaveCount(0);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.mouse.click(500, 300);
  await page.getByRole('textbox', { name: 'Comment' }).fill('Right here');
  const created = page.waitForResponse((r) => r.url().endsWith('/v1/comments') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post' }).click();
  const { number } = (await (await created).json()).comment;
  await expect(draft()).toHaveCount(0);
  await expect.poll(() => tip(`[data-pin-number="${number}"]`)).toEqual({ x: 500, y: 300 });
});

test('the form never covers the mark, at the edges and on a phone', async () => {
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 780 }]) {
    await page.setViewportSize(size);
    await page.goto('/plain/');
    await commentMode(page);
    await pickMode(page);
    for (const [x, y] of [[60, 200], [size.width / 2, 400], [size.width - 60, 200], [size.width - 60, size.height - 70]] as const) {
      await page.mouse.click(x, y);
      await expect(draft()).toBeVisible();
      await expect.poll(apart, { message: `${size.width}px, click at ${x}, ${y}` }).toBe(true);
      await expect(page.getByRole('textbox', { name: 'Comment' })).toBeFocused();
      await page.waitForTimeout(50);
      await page.keyboard.press('Escape');
      await expect(draft()).toHaveCount(0);
    }
  }
});
