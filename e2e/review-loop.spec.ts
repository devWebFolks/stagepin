import { expect, test, type BrowserContext } from '@playwright/test';
import { API, center, createReviewLink, DASHBOARD, DEV_EMAIL, lastPinNumber, pasteScreenshot, PROJECT_KEY, signInDashboard, STAGING, widgetSignIn, openThread, pickMode, showPanel, commentMode } from './helpers';

// M2 acceptance: a guest comments on a mobile viewport with a pasted screenshot; a member
// opens the same URL on desktop, clicks the card, lands on the element, sees `390 × 844`
// and the screenshot, resolves it. A guest can resolve and reopen as well.

test.describe.configure({ mode: 'serial' });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

let member: BrowserContext;
let guest: BrowserContext;
let reviewUrl = '';
let pinNumber = 0;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  reviewUrl = await createReviewLink(member, '/plain/');
  guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_UA,
  });
});

test.afterAll(async () => {
  await guest.close();
  await member.close();
});

test('a guest comments on a mobile viewport with a pasted screenshot', async () => {
  const page = await guest.newPage();
  await page.goto(reviewUrl);
  const toolbar = page.getByRole('toolbar', { name: 'Stagepin' });
  await pickMode(page);

  const target = page.getByRole('button', { name: 'Book a demo' });
  await target.scrollIntoViewIfNeeded();
  const { x, y } = await center(target);
  await page.touchscreen.tap(x, y);

  await page.getByLabel('Your name').fill('Mia');
  await page.getByLabel('Email').fill('mia@client.example');
  await page.getByRole('textbox', { name: 'Comment' }).fill('Too close to the button above on mobile');
  await pasteScreenshot(page);
  await expect(page.getByRole('img', { name: 'Image 1 to attach' })).toBeVisible();

  const created = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments`) && r.request().method() === 'POST');
  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Post' }).tap();
  const body = await (await created).json();
  expect(body.comment.context).toMatchObject({
    viewport: { w: 390, h: 844 },
    deviceType: 'mobile',
    touch: true,
    breakpoint: 'mobile-portrait',
    os: { name: 'iOS', version: '18.2' },
    // Stored with every comment: browser, its version and the device.
    browser: { name: 'Safari' },
    deviceModel: 'iPhone',
  });
  expect(body.comment.context.browser.version).toMatch(/^\d+(\.\d+)*$/);
  // The pasted image goes in with the comment; the automatic screenshot follows by itself.
  expect(body.comment).toMatchObject({ imageCount: 1, hasScreenshot: false });
  expect((await (await attached).json()).comment).toMatchObject({ imageCount: 1, hasScreenshot: true });
  pinNumber = body.comment.number;
  await expect(page.locator(`[data-pin-number="${pinNumber}"]`)).toBeVisible();
  expect(await lastPinNumber(page)).toBe(pinNumber);
  await page.close();
});

test('a member marks a comment as in review; the client sees who did, the inbox lists it apart', async () => {
  const site = await member.newPage();
  await widgetSignIn(site, '/plain/');
  const thread = await openThread(site, pinNumber);
  const mark = thread.getByRole('button', { name: 'In review' });
  await expect(mark).toHaveAttribute('aria-pressed', 'false');
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await expect(thread).toContainText(/In review by \S/);
  await site.close();

  // The client sees the mark and has no button for it.
  const page = await guest.newPage();
  await page.goto('/plain/');
  const seen = await openThread(page, pinNumber);
  await expect(seen).toContainText(/In review by \S/);
  await expect(seen.getByRole('button', { name: 'In review' })).toHaveCount(0);
  await page.close();

  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  const row = dash.getByRole('row', { name: `Open comment ${pinNumber}` });
  const status = (name: string) => dash.getByRole('group', { name: 'Status' }).getByRole('button', { name });
  await expect(status('Open')).toBeVisible();
  await expect(row).toHaveCount(0);
  await status('In review').click();
  await expect(row).toContainText(/In review by \S/);
  // Resolving and taking it back keeps it in review.
  await row.getByRole('button', { name: `Resolve comment ${pinNumber}` }).click();
  await expect(row).toHaveCount(0);
  await dash.getByRole('button', { name: 'Undo' }).click();
  await expect(row).toContainText(/In review by \S/);
  await dash.close();
});

test('a guest resolves a comment, sees their name on it and reopens it', async () => {
  const page = await guest.newPage();
  await page.goto('/plain/');
  const thread = await openThread(page, pinNumber);
  await thread.getByRole('button', { name: 'Resolve', exact: true }).tap();
  await expect(thread).toHaveCount(0);
  await expect(page.locator(`[data-pin-number="${pinNumber}"]`)).toHaveCount(0);

  await showPanel(page);
  await page.getByRole('tab', { name: /Resolved/ }).tap();
  const card = page.getByRole('article', { name: `Comment ${pinNumber}` });
  await expect(card).toContainText('Resolved by Mia');

  // The team sees who it was.
  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await dash.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Resolved' }).click();
  await expect(dash.getByRole('row', { name: `Open comment ${pinNumber}` })).toContainText('Resolved by Mia');
  await dash.close();

  await card.getByRole('button', { name: `Reopen comment ${pinNumber}` }).tap();
  await page.getByRole('tab', { name: /Active/ }).tap();
  await expect(card).toBeVisible();
  await page.close();
});

test('a member on desktop lands on the element, sees the context and screenshot, resolves', async () => {
  const page = await member.newPage();
  // Signed in by the test above; the session stays in the browser.
  await page.goto('/plain/');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

  await showPanel(page);
  const card = page.getByRole('article', { name: `Comment ${pinNumber}` });
  await expect(card).toContainText('Mia');
  // Who, when and what; the device is in the thread's details, for the team.
  await expect(card).not.toContainText('390 × 844');
  // The card is a compact summary; clicking it goes to the element and opens the thread.
  await expect(card).toContainText(`#${pinNumber} · /plain/`);
  // Images are only counted here, without the automatic screenshot.
  await expect(card.getByText('1 image', { exact: true })).toBeVisible();
  await expect(card.getByRole('img')).toHaveCount(0);
  await card.getByRole('button', { name: `Show comment ${pinNumber} on the page` }).click();
  await expect(page.getByRole('button', { name: 'Book a demo' })).toBeInViewport();
  await expect(card).toHaveClass(/selected/);
  const thread = page.getByRole('dialog', { name: `Comment ${pinNumber} thread` });
  await expect(thread).toContainText('Mia');
  // The image is served through the authenticated API route as a blob.
  const shot = thread.getByRole('img', { name: 'Image 1 attached to the comment' });
  await expect(shot).toBeVisible();
  expect(await shot.getAttribute('src')).toMatch(/^blob:/);
  // The 3200 px paste was downscaled to 2000 px on the long edge before upload.
  expect(await shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2000);

  // Clicking the thumbnail opens it in a full-screen lightbox; Esc closes it, the thread stays.
  await thread.getByRole('button', { name: 'Open image 1 full size' }).click();
  const lightbox = page.getByRole('dialog', { name: 'Image 1', exact: true });
  await expect(lightbox.getByRole('img', { name: 'Full-size image 1' })).toBeVisible();
  const big = await lightbox.getByRole('img').boundingBox();
  expect(big!.width).toBeGreaterThan(900);
  // The automatic screenshot is not among the added images; it is in the details.
  await expect(lightbox.getByRole('button', { name: 'Next image' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(lightbox).toHaveCount(0);
  await expect(thread).toBeVisible();
  await expect(card).toBeVisible();

  await expect(thread.getByRole('img', { name: 'Screenshot attached to the comment' })).toHaveCount(0);
  await thread.getByText('Details').click();
  await expect(thread.getByRole('img', { name: 'Screenshot attached to the comment' })).toBeVisible();
  await expect(thread).toContainText('iOS 18.2');
  await expect(thread).toContainText('mobile-portrait');

  // Resolving closes the thread and takes the comment off the page.
  await thread.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(thread).toHaveCount(0);
  await expect(page.getByRole('article', { name: `Comment ${pinNumber}` })).toHaveCount(0);
  await expect(page.locator(`[data-pin-number="${pinNumber}"]`)).toHaveCount(0);

  await page.getByRole('tab', { name: /Resolved/ }).click();
  const resolved = page.getByRole('article', { name: `Comment ${pinNumber}` });
  await expect(resolved.getByRole('button', { name: `Reopen comment ${pinNumber}` })).toBeVisible();
  await page.close();
});

test('replies, edits and deletes in the panel', async () => {
  const page = await member.newPage();
  await page.goto('/plain/');
  await showPanel(page);
  await page.getByRole('tab', { name: /Resolved/ }).click();
  // Replies live in the thread popover; the card only counts them.
  const listCard = page.getByRole('article', { name: `Comment ${pinNumber}` });
  await expect(listCard).not.toContainText('reply');
  const card = await openThread(page, pinNumber);
  await card.getByRole('textbox', { name: `Reply to comment ${pinNumber}` }).fill('Fixed in the next publish');
  await card.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(card.locator('.reply')).toContainText('Fixed in the next publish');
  await expect(listCard).toContainText('1 reply');
  await expect(listCard).not.toContainText('Fixed in the next publish');
  // Enter sends a reply too.
  await card.getByRole('textbox', { name: `Reply to comment ${pinNumber}` }).fill('Second');
  await page.keyboard.press('Enter');
  await expect(listCard).toContainText('2 replies');
  page.once('dialog', (d) => d.accept());
  await card.locator('.reply').last().getByRole('button', { name: 'Delete' }).click();
  await expect(listCard).toContainText('1 reply');

  await card.locator('.reply').getByRole('button', { name: 'Edit' }).click();
  await card.getByRole('textbox', { name: 'Edit comment' }).fill('Fixed in publish 42');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.locator('.reply')).toContainText('Fixed in publish 42');

  page.once('dialog', (d) => d.accept());
  await card.locator('.reply').getByRole('button', { name: 'Delete' }).click();
  await expect(card.locator('.reply')).toHaveCount(0);
  await page.close();
});

test('a card from another page navigates there and focuses the pin', async () => {
  // Guest comments on the pricing page.
  const g = await guest.newPage();
  await g.goto('/plain/pricing.html');
  await pickMode(g);
  const studio = g.getByRole('button', { name: 'Choose Studio' });
  await studio.scrollIntoViewIfNeeded();
  const p = await center(studio);
  await g.touchscreen.tap(p.x, p.y);
  await g.getByRole('textbox', { name: 'Comment' }).fill('Price missing');
  await g.getByRole('button', { name: 'Post' }).tap();
  await expect(g.locator('.composer')).toHaveCount(0);
  const studioPin = await lastPinNumber(g);
  await g.close();

  // Member on the home page opens "All pages" and clicks that card.
  const page = await member.newPage();
  await page.goto('/plain/');
  await showPanel(page);
  await page.getByRole('combobox', { name: 'Pages' }).selectOption({ label: 'All pages' });
  const card = page.getByRole('article', { name: `Comment ${studioPin}` });
  await expect(card).toContainText('/plain/pricing.html');
  await card.getByRole('button', { name: `Show comment ${studioPin} on the page` }).click();

  await page.waitForURL(`**/plain/pricing.html#stagepin-${studioPin}`);
  await expect(page.getByRole('article', { name: `Comment ${studioPin}` })).toHaveClass(/selected/);
  await expect(page.getByRole('dialog', { name: `Comment ${studioPin} thread` })).toBeVisible();
  await expect(page.locator(`[data-pin-number="${studioPin}"]`)).toBeVisible();
  await page.close();
});

test('the dashboard comments table lists root comments with their viewport', async () => {
  const page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Mia' }).first();
  // The browser and screen on one line; the rest of the environment is in the sheet.
  await expect(row).toContainText(/Safari \d+ · 390 × 844/);
  // The inbox shows what is open; the resolved ones are one click away.
  await expect(page.getByRole('row', { name: `Open comment ${pinNumber}` })).toHaveCount(0);
  await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Resolved' }).click();
  // A row opens the comment in a sheet, with the way to its pin on the staging page.
  await page.getByRole('row', { name: `Open comment ${pinNumber}` }).click();
  await expect(page.getByRole('dialog', { name: `Comment #${pinNumber}` })).toContainText('iPhone (mobile), iOS 18.2');
  await expect(page.getByRole('dialog', { name: `Comment #${pinNumber}` }).getByRole('link', { name: 'Open on page' })).toHaveAttribute(
    'href',
    `${STAGING}/plain/#stagepin-${pinNumber}`,
  );
  await page.close();
});

test('a member resolves and archives a comment from the dashboard; archived comments leave the staging site', async () => {
  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  const row = dash.getByRole('row').filter({ hasText: '/plain/pricing.html' });
  const number = Number(await row.getByRole('cell').nth(1).innerText());

  const status = (name: string) => dash.getByRole('group', { name: 'Status' }).getByRole('button', { name });

  // Resolve and reopen, the same states the widget shows.
  await row.getByRole('button', { name: `Resolve comment ${number}` }).click();
  await expect(row).toHaveCount(0);
  await status('Resolved').click();
  await row.getByRole('button', { name: `Reopen comment ${number}` }).click();
  await expect(row).toHaveCount(0);
  await status('Open').click();
  await expect(row).toBeVisible();

  // The pin is on the staging page while the comment is live.
  const site = await member.newPage();
  await site.goto('/plain/pricing.html');
  await commentMode(site);
  const pin = site.locator(`[data-pin-number="${number}"]`);
  await expect(pin).toBeVisible();

  // Archive: the row leaves the table (for the Archived list) and the site loses the pin and the card.
  await row.getByRole('button', { name: `Archive comment ${number}` }).click();
  await expect(row).toHaveCount(0);
  await site.reload();
  await expect(site.getByRole('toolbar', { name: 'Stagepin' })).toBeVisible();
  await expect(pin).toHaveCount(0);
  await showPanel(site);
  await site.getByRole('combobox', { name: 'Pages' }).selectOption({ label: 'All pages' });
  await expect(site.getByRole('article', { name: `Comment ${number}` })).toHaveCount(0);

  // Restore from the archived list: the pin is back.
  await status('Archived').click();
  await expect(row).toContainText('Archived');
  await row.getByRole('button', { name: `Restore comment ${number}` }).click();
  await expect(row).toHaveCount(0);
  await site.reload();
  await expect(pin).toBeVisible();
  await site.close();
  await dash.close();
});

test('Copy link on a comment gives a link that opens the widget on that comment for a colleague', async ({ browser }) => {
  await member.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: STAGING });
  const page = await member.newPage();
  await page.goto('/plain/pricing.html');
  await commentMode(page);
  await expect(page.locator('[data-pin-number]').first()).toBeVisible();
  const number = await lastPinNumber(page);
  const thread = await openThread(page, number);
  await thread.getByRole('button', { name: 'More actions' }).click();
  const shared = page.waitForResponse((r) => r.url().includes('/v1/share-token'));
  await shared;
  await thread.getByRole('menuitem', { name: 'Copy link' }).click();
  await expect(thread).toContainText('Link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).searchParams.get('review')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(new URL(link).hash).toBe(`#stagepin-${number}`);

  // A colleague with no session: the widget appears, the thread is open, the token leaves the URL.
  const fresh = await browser.newContext();
  const theirs = await fresh.newPage();
  await theirs.goto(link);
  await expect(theirs.getByRole('dialog', { name: `Comment ${number} thread` })).toBeVisible();
  expect(new URL(theirs.url()).searchParams.get('review')).toBeNull();
  await fresh.close();

  // The member opening the same link stays a member instead of turning into a guest.
  await page.goto(link);
  const again = page.getByRole('dialog', { name: `Comment ${number} thread` });
  await expect(again).toBeVisible();
  await expect(again.getByRole('button', { name: 'Resolve', exact: true })).toBeVisible();
  await page.close();
});
