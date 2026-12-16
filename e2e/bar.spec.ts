import { expect, test, type BrowserContext } from '@playwright/test';
import { browseMode, commentMode, commentsButton, createReviewLink, DEV_EMAIL, modeSwitch, signInDashboard, widgetSignIn } from './helpers';

// The bar along the bottom in Comment mode: comments, people, sharing, rounds, the account.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let reviewUrl: string;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  reviewUrl = await createReviewLink(member, '/plain/');
});

test.afterAll(async () => {
  await member.close();
});

test('the switch brings the bar, not the sidebar; the sidebar opens from its button and stays open', async () => {
  const page = await member.newPage();
  await widgetSignIn(page);
  const panel = page.getByRole('complementary', { name: 'Comments' });
  await browseMode(page);
  await expect(commentsButton(page)).toHaveCount(0);

  await modeSwitch(page).click();
  await expect(commentsButton(page)).toBeVisible();
  await expect(panel).toHaveCount(0);

  await commentsButton(page).click();
  await expect(panel).toBeVisible();
  // The toolbar moves beside the sidebar, so it stays usable.
  await expect
    .poll(async () => {
      const bar = (await page.getByRole('toolbar', { name: 'Stagepin' }).boundingBox())!;
      return bar.x + bar.width - (await panel.boundingBox())!.x;
    })
    .toBeLessThanOrEqual(0);
  await page.reload();
  await expect(panel).toBeVisible();
  await commentsButton(page).click();
  await expect(panel).toHaveCount(0);

  // The page gets room for the bar, and gets its own layout back without it.
  await expect(page.locator('html')).toHaveAttribute('style', /padding-bottom: 72px/);
  await browseMode(page);
  await expect(page.locator('html')).not.toHaveAttribute('style', /.*/);
  await page.close();
});

test('the pill grows into a floating toolbar around the switch and back, also when hurried', async () => {
  const page = await member.newPage();
  await page.goto('/plain/');
  await browseMode(page);
  const toolbar = page.getByRole('toolbar', { name: 'Stagepin' });
  const width = async () => Math.round((await toolbar.boundingBox())!.width);
  // Let an earlier shrink finish before measuring.
  await expect(async () => {
    const first = await width();
    await page.waitForTimeout(100);
    expect(await width()).toBe(first);
  }).toPass();
  const pill = await width();
  const box = (await modeSwitch(page).boundingBox())!;
  const press = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await press();
  await expect(commentsButton(page)).toBeVisible();
  await expect.poll(width).toBeGreaterThan(pill + 200);
  const full = (await toolbar.boundingBox())!;
  expect(full.width).toBeLessThan(1280 - 200);
  expect(full.y + full.height).toBeLessThan(800);

  // The switch stays under the pointer, so pressing the same spot goes back, even mid-way.
  await press();
  await press();
  await press();
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expect(commentsButton(page)).toHaveCount(0);
  await expect.poll(width).toBe(pill);
  await page.close();
});

test('people on the site see each other in the bar; Share copies a link that works', async ({ browser }) => {
  await member.grantPermissions(['clipboard-read', 'clipboard-write']);
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const theirs = await guest.newPage();
  await theirs.goto(reviewUrl);
  await commentMode(theirs);
  // A client gets no rounds, and can give their name without commenting first.
  await expect(theirs.getByRole('button', { name: 'New round' })).toHaveCount(0);
  await theirs.getByRole('button', { name: 'Account: no name yet' }).click();
  await theirs.getByRole('menuitem', { name: 'Add name and email' }).click();
  const details = theirs.getByRole('dialog', { name: 'Your details' });
  await details.getByLabel('Your name').fill('Boss');
  await details.getByLabel('Email').fill('boss@client.example');
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(details).toHaveCount(0);
  await expect(theirs.getByRole('button', { name: 'Account: Boss' })).toBeVisible();

  const page = await member.newPage();
  await page.goto('/plain/');
  await commentMode(page);
  const people = page.getByRole('button', { name: /^Viewed by .*Boss \(here now\)/ });
  await expect(people).toBeVisible();
  await people.click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await expect(share.getByRole('list', { name: 'Viewed by' })).toContainText('Boss');
  await expect(share).not.toContainText('boss@client.example');
  await share.getByRole('button', { name: 'Copy link' }).click();
  await expect(share.getByRole('button', { name: 'Copied' })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await page.keyboard.press('Escape');
  await expect(share).toHaveCount(0);
  // Esc closed the dialog only.
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.close();
  await guest.close();

  const fresh = await browser.newContext();
  const opened = await fresh.newPage();
  await opened.goto(link);
  await expect(modeSwitch(opened)).toBeVisible();
  await fresh.close();
});

test('on a phone the bar fits, and the account menu takes over the round button', async () => {
  const page = await member.newPage();
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/plain/');
    await commentMode(page);
    const toolbar = page.getByRole('toolbar', { name: 'Stagepin' });
    const boxes = await toolbar.locator('button:visible, select:visible').evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })),
    );
    boxes.sort((a, b) => a.left - b.left);
    expect(boxes[0]!.left).toBeGreaterThanOrEqual(0);
    expect(boxes.at(-1)!.right).toBeLessThanOrEqual(width);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.left).toBeGreaterThanOrEqual(boxes[i - 1]!.right);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'New round' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Account:/ }).click();
  await page.getByRole('menuitem', { name: 'New round' }).click();
  const dialog = page.getByRole('dialog', { name: 'New round' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Never mind' }).click();
  await expect(dialog).toHaveCount(0);
  await page.close();
});

test('signing out leaves the button to sign back in', async () => {
  const page = await member.newPage();
  await page.goto('/plain/');
  await commentMode(page);
  await page.getByRole('button', { name: /^Account:/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: /^Continue as/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('toolbar', { name: 'Stagepin' })).toHaveCount(0);
  await page.close();
});
