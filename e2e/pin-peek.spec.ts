import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { commentOn, DEV_EMAIL, openThread, pickMode, signInDashboard, widgetSignIn } from './helpers';

// Pointing at a pin shows its comment; a click opens the whole thread.

let member: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, '/plain/');
});

test.afterAll(() => member.close());

const pin = (number: number) => page.locator(`[data-pin-number="${number}"]`);
const peek = () => page.locator('.peek');

test('the comment shows under the pointer, and a click on it opens the thread', async () => {
  const number = await commentOn(page, page.getByRole('button', { name: 'Get started' }), 'Read me without a click');
  const thread = await openThread(page, number);
  await thread.getByRole('textbox', { name: 'Reply' }).fill('An answer');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(thread.getByRole('listitem').filter({ hasText: 'An answer' })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(thread).toHaveCount(0);
  await pickMode(page);

  await page.mouse.move(5, 5);
  await expect(peek()).toHaveCount(0);
  await pin(number).hover();
  await expect(peek()).toContainText('Read me without a click');
  await expect(peek()).toContainText('1 reply');
  await expect(peek()).not.toContainText('An answer');
  await expect(thread).toHaveCount(0);

  // The pointer can move over the text without losing it, and leaving takes it away.
  const box = (await peek().boundingBox())!;
  await page.mouse.move(box.x + box.width - 10, box.y + box.height / 2, { steps: 5 });
  await page.waitForTimeout(200);
  await expect(peek()).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(peek()).toHaveCount(0);

  await pin(number).hover();
  await expect(peek()).toBeVisible();
  await peek().getByText('Read me without a click').click();
  await expect(thread).toBeVisible();
  await expect(thread).toContainText('An answer');
  await expect(peek()).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('it stays inside the window by the edges', async () => {
  for (const [x, y] of [[1270, 300], [1270, 60], [4, 60]] as const) {
    await pickMode(page);
    await page.mouse.click(x, y);
    const body = `${'A long comment that takes many lines. '.repeat(12)}${x}-${y}`;
    await page.getByRole('textbox', { name: 'Comment' }).fill(body);
    const created = page.waitForResponse((r) => r.url().endsWith('/v1/comments') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Post' }).click();
    const { number } = (await (await created).json()).comment;
    await page.mouse.move(640, 600);
    await pin(number).hover();
    await expect(peek()).toBeVisible();
    await page.waitForTimeout(250); // grown to its size
    const box = (await peek().boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
    expect(box.y + box.height).toBeLessThanOrEqual(800);
    expect(box.height).toBeLessThanOrEqual(200);
    await page.mouse.move(640, 600);
    await expect(peek()).toHaveCount(0);
  }
});
