import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { center, commentMode, DEV_EMAIL, hidePanel, openThread, showPanel, signInDashboard, widgetSignIn } from './helpers';

// Beside the open sidebar the page looks exactly as in a window that is narrower by the
// sidebar: its media queries, vw units and the percentages of fixed boxes all follow.

const SIDEBAR = 240;
let member: BrowserContext;
let page: Page;

/** Left, width and height of everything on the page, counted from the page's left edge. */
const layout = (p: Page, from: number) =>
  p.evaluate((left) => {
    const own = Array.from(document.querySelectorAll<HTMLElement>('body *')).filter((el) => el.className || el.localName === 'i' || el.style.width);
    return own.map((el) => {
      const r = el.getBoundingClientRect();
      const shown = r.width > 0;
      return `${el.className || el.localName}: ${shown ? Math.round(r.left - left) : '-'} ${Math.round(r.width)}x${Math.round(r.height)}`;
    });
  }, from);

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1440, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, '/narrow/');
  await commentMode(page);
});

test.afterAll(() => member.close());

for (const width of [1440, 1300, 1200, 1024]) {
  test(`in a window of ${width} px the page is laid out for ${width - SIDEBAR} px`, async ({ browser }) => {
    const plain = await browser.newContext({ viewport: { width: width - SIDEBAR, height: 800 } });
    const reference = await plain.newPage();
    await reference.goto('/narrow/');
    const expected = await layout(reference, 0);
    await plain.close();

    await page.setViewportSize({ width, height: 800 });
    const before = await layout(page, 0);
    await showPanel(page);
    await expect.poll(() => layout(page, SIDEBAR)).toEqual(expected);
    // Reached from another window size as well, with the sidebar open.
    await page.setViewportSize({ width: width + 100, height: 800 });
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => layout(page, SIDEBAR)).toEqual(expected);

    await hidePanel(page);
    await expect.poll(() => layout(page, 0)).toEqual(before);
  });
}

test('rules added while the sidebar is open follow too', async () => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await showPanel(page);
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '@media (max-width: 991px) { .side { outline: 7px solid red; } }';
    document.head.append(style);
  });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.side')!).outlineWidth)).toBe('7px');
  await hidePanel(page);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.side')!).outlineStyle)).toBe('none');
});

test('a comment keeps the width the page was laid out for, and so does its screenshot', async () => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await showPanel(page);
  await page.waitForTimeout(600); // the picture is taken as the page is, so not while it slides
  const posted = page.waitForResponse((r) => /\/v1\/comments$/.test(r.url()) && r.request().method() === 'POST');
  const patched = page.waitForResponse((r) => /\/v1\/comments\//.test(r.url()) && r.request().method() === 'PATCH');
  const { x, y } = await center(page.locator('h1.title'));
  await page.mouse.click(x, y);
  await page.getByRole('textbox', { name: 'Comment' }).fill('Narrower than the window');
  await page.getByRole('button', { name: 'Post' }).click();
  const { comment } = await (await posted).json();
  expect(comment.context.viewport.w).toBe(1200 - SIDEBAR);
  await patched;

  const thread = await openThread(page, comment.number);
  await thread.getByText('Details').click();
  const shot = thread.getByRole('img', { name: 'Screenshot attached to the comment' });
  const colours = () =>
    shot.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      // The third row of the grid (one column only below 992 px), and the 30vw strip up to its end.
      return [[60, 380], [280, 518], [296, 518]].map(([px, py]) => Array.from(ctx.getImageData(px!, py!, 1, 1).data.slice(0, 3)));
    });
  const expected = [[199, 210, 254], [249, 168, 212], [255, 255, 255]];
  // Compression moves a colour by a step or two.
  const off = (await colours()).flatMap((c, i) => c.map((v, j) => Math.abs(v - expected[i]![j]!)));
  expect(Math.max(...off)).toBeLessThanOrEqual(6);
});

test('a browser that does not tell percentages still keeps fixed boxes inside the page', async () => {
  const other = await member.newPage();
  await other.addInitScript(() => delete (Element.prototype as { computedStyleMap?: unknown }).computedStyleMap);
  await other.setViewportSize({ width: 1440, height: 800 });
  await other.goto('/narrow/');
  await commentMode(other);
  await showPanel(other);
  for (const part of ['.nav', '.toast', '.side', '.sheet']) {
    await expect.poll(() => other.locator(`body > ${part}`).evaluate((el) => el.getBoundingClientRect().left), part).toBeGreaterThanOrEqual(SIDEBAR - 1);
    await expect.poll(() => other.locator(`body > ${part}`).evaluate((el) => el.getBoundingClientRect().right), part).toBeLessThanOrEqual(1441);
  }
  await other.close();
});
