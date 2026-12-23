import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { DASHBOARD, DEV_EMAIL, createReviewLink, joinAsGuest, modeSwitch, revokeReviewLink, signInDashboard, STAGING, widgetRoot } from './helpers';

// The site's one link: the team comes in under their own names with nothing to press,
// everyone else as a guest, and a teammate who is not signed in is asked to.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let direct = '';
/** The link as Share gives it, to the fixture's port and path. */
let link = '';

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
};

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  direct = await createReviewLink(member);
  link = `${DASHBOARD}/?review=${new URL(direct).searchParams.get('review')}&to=${STAGING}/plain/`;
});

test.afterAll(async () => {
  await member.close();
});

test('someone on the team lands on the site signed in', async () => {
  const page = await member.newPage();
  await page.goto(link);
  await page.waitForURL(`${STAGING}/plain/`);
  await modeSwitch(page).click();
  // No question about a name: the bar is there at once, with what only the team has.
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('dialog', { name: 'Share this site' }).getByRole('link', { name: /^Invite people/ })).toBeVisible();
  await shot(page, 'link-member-share');
  await page.close();
});

test('the link turns a guest of this browser into the member they are', async () => {
  const page = await member.newPage();
  await page.goto(`${STAGING}/plain/`);
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('stagepin:')).forEach((k) => localStorage.removeItem(k)));
  await page.goto(direct);
  await modeSwitch(page).click();
  await expect(page.getByRole('dialog', { name: 'Continue as guest' })).toBeVisible();

  await page.goto(link);
  await page.waitForURL(`${STAGING}/plain/`);
  await modeSwitch(page).click();
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.close();
});

test('everyone else gives a name and an email', async ({ page }) => {
  await page.goto(link);
  await page.waitForURL(`${STAGING}/plain/`);
  await joinAsGuest(page, 'Rita', 'rita@client.example');
  await expect(page.getByRole('button', { name: 'Account: Rita' })).toBeVisible();
});

test('a teammate who is not signed in is asked to sign in, and comes back ready to comment', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(link);
  await page.waitForURL(`${STAGING}/plain/`);
  await modeSwitch(page).click();
  const join = page.getByRole('dialog', { name: 'Continue as guest' });
  await expect(join.getByText('On the team?')).toBeVisible();
  await expect.poll(() => join.getByRole('img', { name: 'WebFolks' }).evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await shot(page, 'link-guest');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, 'link-guest-390');
  await page.setViewportSize({ width: 1280, height: 800 });

  // The email alone lets nobody in.
  await join.getByLabel('Your name').fill('Not me');
  await join.getByLabel('Email').fill(DEV_EMAIL);
  await join.getByRole('button', { name: 'Continue', exact: true }).click();
  const team = page.getByRole('dialog', { name: 'Sign in to comment' });
  await expect(team).toContainText(`${DEV_EMAIL} is on the team of this site.`);
  await shot(page, 'link-team-email');
  await team.getByRole('button', { name: 'Use another email' }).click();
  await expect(join.getByLabel('Email')).toHaveValue(DEV_EMAIL);

  // Signed in to the dashboard meanwhile, the window closes by itself.
  await signInDashboard(context, DEV_EMAIL);
  const popup = page.waitForEvent('popup');
  await join.getByRole('button', { name: 'Sign in', exact: true }).click();
  await (await popup).waitForEvent('close');
  await expect(join).toHaveCount(0);
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('dialog', { name: 'Share this site' }).getByRole('link', { name: /^Invite people/ })).toBeVisible();
  await context.close();
});

test('a code that no longer works leaves the button to sign in', async ({ page }) => {
  await page.goto(`/plain/?stagepin=${'x'.repeat(43)}`);
  await expect(page.getByRole('button', { name: 'Sign in to Stagepin' })).toBeVisible();
  expect(page.url()).toBe(`${STAGING}/plain/`);
});

test('a link that was turned off says so, under the agency name', async ({ page }) => {
  await revokeReviewLink(member, direct);
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Stagepin');
  await shot(page, 'link-gone');
  await page.goto(`${STAGING}/plain/`);
  await expect(widgetRoot(page)).toHaveCount(0);
});
