import { expect, test, type Locator, type Page } from '@playwright/test';

// M0 acceptance: on fixtures/plain, click a button, save a comment, reload: the pin is
// on the same button. Resize to 390 px: the pin stays on the button.

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function expectPinOn(page: Page, pin: Locator, target: Locator) {
  await expect(pin).toBeVisible();
  // Let the widget recompute positions on the next animation frame.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const p = await center(pin);
  const { box } = await center(target);
  expect(p.x).toBeGreaterThanOrEqual(box.x);
  expect(p.x).toBeLessThanOrEqual(box.x + box.width);
  expect(p.y).toBeGreaterThanOrEqual(box.y);
  expect(p.y).toBeLessThanOrEqual(box.y + box.height);
}

test('a pinned comment survives reload and a 390 px viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/plain/');

  const toolbar = page.getByRole('toolbar', { name: 'Stagepin' });
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole('button', { name: 'Comment', exact: true }).click();

  const target = page.locator('#get-started');
  const { box } = await center(target);
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);

  // Comment mode swallows the site's own click handler.
  await expect(page.locator('#clicks')).toHaveText('0');

  await page.getByRole('textbox', { name: 'Comment' }).fill('Make this button bigger');
  await page.getByRole('button', { name: 'Post' }).click();

  const pin = page.locator('[data-pin-number="1"]');
  await expectPinOn(page, pin, target);

  await page.reload();
  await expectPinOn(page, pin, target);

  await page.setViewportSize({ width: 390, height: 844 });
  await target.scrollIntoViewIfNeeded();
  await expectPinOn(page, pin, target);

  // Back to Browse mode the site works normally again.
  await page.setViewportSize({ width: 1280, height: 800 });
  await target.click();
  await expect(page.locator('#clicks')).toHaveText('1');
});

test('the panel lists the comment and its author', async ({ page }) => {
  await page.goto('/plain/');
  await page.getByRole('button', { name: /Comments panel/ }).click();
  const panel = page.getByRole('complementary', { name: 'Comments' });
  await expect(panel).toContainText('Make this button bigger');
  await expect(panel).toContainText('dev');
});

test('a host outside allowed_hosts gets no widget', async ({ page }) => {
  // Only localhost and 127.0.0.1 are seeded as staging hosts.
  const res = await page.request.post('http://localhost:8787/v1/widget/boot', {
    headers: { Origin: 'https://production.example.com' },
    data: { projectKey: 'proj_dev0000000000001' },
  });
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('host_not_allowed');
});
