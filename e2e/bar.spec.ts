import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { browseMode, commentMode, commentsButton, createReviewLink, DEV_EMAIL, modeSwitch, signInDashboard, widgetSignIn, joinAsGuest } from './helpers';

// The bar along the bottom in Comment mode: comments, people, sharing, the account.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let reviewUrl: string;

/** SHOTS=<dir> also saves screenshots for review. */
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400); // past the dialog's entrance
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}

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
  // The sidebar ends where the bar begins, so the bar stays usable.
  await expect
    .poll(async () => {
      const bar = (await page.getByRole('toolbar', { name: 'Review' }).boundingBox())!;
      const side = (await panel.boundingBox())!;
      return bar.y - (side.y + side.height);
    })
    .toBe(0);
  await page.reload();
  await expect(panel).toBeVisible();
  await commentsButton(page).click();
  await expect(panel).toHaveCount(0);

  await page.close();
});

test('the logo opens into a button under the pointer, and a click turns it into the bar', async () => {
  const page = await member.newPage();
  await page.goto('/plain/');
  await browseMode(page);
  await page.mouse.move(10, 10);
  const toolbar = page.getByRole('toolbar', { name: 'Review' });
  const size = async () => {
    const box = (await toolbar.boundingBox())!;
    return [Math.round(box.width), Math.round(box.height)];
  };
  await expect.poll(size).toEqual([34, 34]);

  await modeSwitch(page).hover();
  await expect.poll(async () => (await size())[0]).toBeGreaterThan(120);
  await expect(page.getByText('Turn on comments')).toHaveCSS('opacity', '1');
  await expect(modeSwitch(page)).toHaveAttribute('title', 'Turn on to comment the page (C)');
  await page.mouse.move(10, 10);
  await expect.poll(size).toEqual([34, 34]);

  await modeSwitch(page).click();
  await expect.poll(size).toEqual([1280, 44]);
  // Turned off under the pointer it stays the logo, and opens again once the pointer comes back.
  await modeSwitch(page).click();
  await expect.poll(size).toEqual([34, 34]);
  await page.mouse.move(10, 10);
  await modeSwitch(page).hover();
  await expect.poll(async () => (await size())[0]).toBeGreaterThan(120);
  await page.close();
});

test('the pill grows into a bar along the edge and back, also when hurried', async () => {
  const page = await member.newPage();
  await page.goto('/plain/');
  await browseMode(page);
  const toolbar = page.getByRole('toolbar', { name: 'Review' });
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
  await expect.poll(width).toBe(1280);
  await expect.poll(async () => Math.round((await toolbar.boundingBox())!.y)).toBe(800 - 44);

  // The same switch goes back, also when it is pressed again mid-way.
  await modeSwitch(page).click();
  await modeSwitch(page).click({ force: true });
  await modeSwitch(page).click({ force: true });
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expect(commentsButton(page)).toHaveCount(0);
  await expect.poll(width).toBe(pill);
  await page.close();
});

test('a picture and a letter stand at one height among the people in the bar', async () => {
  const page = await member.newPage();
  const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="navy"/></svg>';
  await page.route('**/v1/avatars/pictured*', (route) => route.fulfill({ contentType: 'image/svg+xml', body: picture }));
  await page.route(/\/v1\/viewers/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const extra = (id: string, avatarUrl: string | null) => ({ id, name: id, kind: 'member', isYou: false, online: true, seenAt: new Date().toISOString(), avatarUrl });
    await route.fulfill({ response: res, json: { ...json, viewers: [...(json.viewers ?? []), extra('Pictured', '/v1/avatars/pictured?v=1'), extra('Lettered', null)] } });
  });
  await page.goto('/plain/');
  await commentMode(page);
  const faces = page.getByRole('button', { name: /^Viewed by .*Pictured/ }).locator('.avatar');
  await expect(faces.and(page.locator('img'))).toHaveCount(1);
  await shot(page, 'bar-people');
  const tops = await faces.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top));
  expect(tops.length).toBeGreaterThan(1);
  expect(new Set(tops).size).toBe(1);
  await browseMode(page);
  await page.close();
});

test('people on the site see each other in the bar; Share copies a link that works', async ({ browser }) => {
  await member.grantPermissions(['clipboard-read', 'clipboard-write']);
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const theirs = await guest.newPage();
  await theirs.goto(reviewUrl);
  await joinAsGuest(theirs, 'Boss', 'boss@client.example');
  await expect(theirs.getByRole('button', { name: 'Account: Boss' })).toBeVisible();

  const page = await member.newPage();
  await page.goto('/plain/');
  await commentMode(page);
  const people = page.getByRole('button', { name: /^Viewed by .*Boss \(here now\)/ });
  await expect(people).toBeVisible();
  await people.click();
  const share = page.getByRole('dialog', { name: 'Share this site' });
  await expect(share.getByRole('list', { name: 'Guests' })).toContainText('Boss');
  await expect(share).not.toContainText('boss@client.example');
  await expect(share.getByRole('list', { name: 'Who has access' })).toContainText('Anyone with the linkcan comment');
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

test('Share opens ready from the bar: the link is asked for once a page, the team is already there', async () => {
  await member.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await member.newPage();
  await page.goto('/plain/');
  // As for someone who has just signed in: no link known yet.
  await page.evaluate(() => {
    for (const [key, value] of Object.entries(localStorage)) {
      if (!key.includes(':session:')) continue;
      const { shareToken: _, ...session } = JSON.parse(value);
      localStorage.setItem(key, JSON.stringify(session));
    }
  });
  let asked = 0;
  page.on('request', (r) => {
    if (r.url().includes('/v1/share-token') && r.method() === 'POST') asked++;
  });
  await page.reload();
  const first = Promise.all([
    page.waitForResponse((r) => r.url().includes('/v1/share-token') && r.request().method() === 'POST'),
    page.waitForResponse((r) => r.url().includes('/v1/team?') && r.request().method() === 'GET'),
  ]);
  await commentMode(page);
  await first;
  await page.route('**/v1/team?**', () => undefined); // no answer from here on
  const share = page.getByRole('dialog', { name: 'Share this site' });
  const copied = async () => {
    await share.getByRole('button', { name: 'Copy link' }).click();
    await expect(share.getByRole('button', { name: 'Copied' })).toBeVisible();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  let link = '';
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Share' }).click();
    await expect(share.getByRole('list', { name: 'Who has access' })).toContainText('owner');
    link = await copied();
    expect(link).toMatch(/[?&]review=[A-Za-z0-9_-]{43}/);
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);
  }

  expect(asked).toBe(1);

  // Another page of the site asks again: the owner may have replaced the link since.
  await page.goto('/plain/pricing.html');
  await page.getByRole('button', { name: 'Share' }).click();
  const here = new URL(await copied());
  expect(here.searchParams.get('review')).toBe(new URL(link).searchParams.get('review'));
  expect(asked).toBe(2);
  await page.close();
});

test('in Share a member sees the team and invites after agreeing in a window of the dashboard; a client gets only the link', async ({ browser }) => {
  const page = await member.newPage();
  await page.goto('/plain/');
  await commentMode(page);
  await page.getByRole('button', { name: 'Share' }).click();
  const share = page.getByRole('dialog', { name: 'Share this site' });
  const people = share.getByRole('list', { name: 'Who has access' });
  await expect(people.getByRole('listitem').filter({ hasText: '(you)' })).toContainText('owner');
  await shot(page, 'widget-share-member');

  const field = share.getByLabel('Emails to invite');
  await field.fill('nonsense');
  await share.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(share.getByText('“nonsense” is not a valid email')).toBeVisible();
  // The widget's own token cannot invite: a small window of the dashboard asks first.
  await field.fill('anna@stagepin.local, Oleh@stagepin.local');
  const [popup] = await Promise.all([page.waitForEvent('popup'), field.press('Enter')]);
  await expect(popup.getByRole('heading', { name: 'Invite to Plain fixture?' })).toBeVisible();
  await expect(popup.getByRole('list', { name: 'People to invite' }).getByRole('listitem')).toHaveText(['anna@stagepin.local', 'oleh@stagepin.local']);
  await expect(people).not.toContainText('anna@stagepin.local');
  await popup.setViewportSize({ width: 480, height: 560 });
  await shot(popup, 'confirm-invite');
  const confirmUrl = popup.url();
  await Promise.all([popup.waitForEvent('close'), popup.getByRole('button', { name: 'Send 2 invites' }).click()]);
  await expect(people.getByRole('listitem').filter({ hasText: 'anna@stagepin.local' })).toContainText('invited');
  await expect(people).toContainText('oleh@stagepin.local');
  await expect(field).toHaveValue('');
  await shot(page, 'widget-share-invited');

  // The window itself lets nobody else invite: it asks to sign in, then checks the team.
  const outsider = await browser.newContext({ viewport: { width: 480, height: 560 } });
  const direct = await outsider.newPage();
  await direct.goto(confirmUrl);
  await expect(direct.getByLabel('Email')).toBeVisible();
  await expect(direct.locator('body')).not.toContainText('anna@stagepin.local');
  await shot(direct, 'confirm-invite-signed-out');
  await signInDashboard(outsider, 'outsider@stagepin.local', '203.0.113.77');
  await direct.goto(confirmUrl);
  await expect(direct.getByRole('heading', { name: 'No access to this site' })).toBeVisible();
  await expect(direct.getByRole('button', { name: /^Send/ })).toHaveCount(0);
  await shot(direct, 'confirm-invite-no-access');
  await outsider.close();

  await page.setViewportSize({ width: 320, height: 640 });
  await shot(page, 'widget-share-member-320');
  const box = (await share.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(await share.locator('.modal-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.close();

  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const theirs = await guest.newPage();
  await theirs.goto(reviewUrl);
  await joinAsGuest(theirs, 'Client', 'client@client.example');
  await theirs.getByRole('button', { name: 'Share' }).click();
  const simple = theirs.getByRole('dialog', { name: 'Share this site' });
  await expect(simple.getByText('Anyone with the link', { exact: true })).toBeVisible();
  await expect(simple.getByRole('list', { name: 'Viewed by' })).toContainText('(you)');
  await expect(simple.getByRole('button', { name: 'Copy link' })).toBeEnabled();
  await expect(simple.getByLabel('Emails to invite')).toHaveCount(0);
  await expect(simple).not.toContainText('@');
  await shot(theirs, 'widget-share-client');
  // No clipboard here: the link appears to be copied by hand.
  await theirs.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
  });
  await simple.getByRole('button', { name: 'Copy link' }).click();
  await expect(simple.getByLabel('Copy this link by hand')).toHaveValue(/[?&]review=/);
  await guest.close();
});

test('the bar fits from a small phone to a laptop', async () => {
  const page = await member.newPage();
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/plain/');
    await commentMode(page);
    const toolbar = page.getByRole('toolbar', { name: 'Review' });
    await page.waitForTimeout(500); // the bar has opened
    const boxes = await toolbar.locator('button:visible').evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })),
    );
    boxes.sort((a, b) => a.left - b.left);
    expect(boxes[0]!.left).toBeGreaterThanOrEqual(0);
    expect(boxes.at(-1)!.right).toBeLessThanOrEqual(width);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.left).toBeGreaterThanOrEqual(boxes[i - 1]!.right);
  }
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
  await expect(page.getByRole('toolbar', { name: 'Review' })).toHaveCount(0);
  await page.close();
});
