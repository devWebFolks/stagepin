import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, commentOn, DASHBOARD, DEV_EMAIL, openThread, pickFilter, PROJECT_KEY, showPanel, signInDashboard, STAGING, widgetSignIn } from './helpers';

// Invites: the owner invites by email from Share, a developer joins the one project with
// the link in it, invites someone else, works in the widget, and everyone sees who resolved a thread.
// SHOTS=<dir> also saves screenshots for review.

test.describe.configure({ mode: 'serial' });

const TEAMMATE = 'teammate@stagepin.local';
// Own address for magic-link sign-ins, so the other specs keep their per-IP allowance.
const IP = '203.0.113.72';
let owner: BrowserContext;
let teammate: BrowserContext;
let inviteUrl = '';
let number = 0;

async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
}

test.beforeAll(async ({ browser }) => {
  owner = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
  teammate = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
  owner.setDefaultTimeout(8000);
  teammate.setDefaultTimeout(8000);
  await signInDashboard(owner, DEV_EMAIL, IP);
});

test.afterAll(async () => {
  await owner.close();
  await teammate.close();
});

test('the owner invites several people at once from Share', async () => {
  const page = await owner.newPage();
  // Share appears once the widget has run on the site.
  await page.request.post(`${API}/v1/widget/boot`, { headers: { Origin: STAGING }, data: { projectKey: PROJECT_KEY } });
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('button', { name: 'Share this site' }).click();
  const share = page.getByRole('dialog', { name: /^Share/ });
  await share.getByLabel('Emails to invite').fill(`${TEAMMATE}, not-an-email, later@stagepin.local`);
  await share.getByRole('button', { name: 'Invite', exact: true }).click();
  // What did not go through stays in the field.
  await expect(share.getByText('Enter a valid email')).toBeVisible();
  await expect(share.getByLabel('Emails to invite')).toHaveValue('not-an-email, later@stagepin.local');
  await share.getByLabel('Emails to invite').fill('');
  await shot(page, 'team-owner');
  await share.getByRole('button', { name: `${TEAMMATE}: invited` }).click();
  await page.getByRole('menuitem', { name: 'Copy invite' }).click();
  await expect(page.getByText('Invite copied')).toBeVisible();
  inviteUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(inviteUrl).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
  await page.close();
});

test('another account is told whose invite it is', async ({ browser }) => {
  const other = await browser.newContext();
  await signInDashboard(other, 'second@stagepin.local', IP);
  const page = await other.newPage();
  await page.goto(inviteUrl);
  await expect(page.getByText('This invite is for t***@stagepin.local. Sign in with that email.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Join site' })).toHaveCount(0);
  await shot(page, 'invite-other-account');
  await page.getByRole('button', { name: 'Use another account' }).click();
  await expect(page.getByText('Sign in as t***@stagepin.local to join.')).toBeVisible();
  await other.close();
});

test('a developer opens the link, signs in and joins that project', async () => {
  const page = await teammate.newPage();
  await page.goto(inviteUrl);
  await expect(page.getByRole('heading', { name: 'Join Plain fixture' })).toBeVisible();
  await expect(page.getByText(/Invited by/)).toBeVisible();
  await shot(page, 'invite-signed-out');
  await page.close();

  await signInDashboard(teammate, TEAMMATE, IP);
  const join = await teammate.newPage();
  await join.goto(inviteUrl);
  await join.getByRole('button', { name: 'Join site' }).click();
  await expect(join.getByRole('heading', { name: 'Comments', exact: true })).toBeVisible();
  await expect(join.getByRole('main')).toContainText('Plain fixture');
  await expect(join.getByText(/^Shared by /)).toBeVisible();
  // Settings stay with the owner.
  await expect(join.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await expect(join.getByRole('link', { name: 'Team' })).toHaveCount(0);
  // A member invites too, and sees the people in the header.
  await join.getByRole('button', { name: 'Share this site' }).click();
  const share = join.getByRole('dialog', { name: /^Share/ });
  await share.getByLabel('Emails to invite').fill('third@stagepin.local');
  await share.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(join.getByText('Invite sent to third@stagepin.local')).toBeVisible();
  const team = share.getByRole('list', { name: 'Who has access' });
  await expect(team.getByRole('listitem').first()).toContainText('Anyone with the link');
  await expect(team.getByRole('listitem').filter({ hasText: 'third@stagepin.local' })).toContainText('invited');
  // The link is the owner's to replace.
  await expect(share.getByRole('button', { name: /^Anyone with the link/ })).toHaveCount(0);
  await shot(join, 'dashboard-share');
  await share.getByRole('button', { name: 'third@stagepin.local: invited' }).click();
  await join.getByRole('menuitem', { name: 'Cancel invite' }).click();
  await expect(team.getByRole('listitem').filter({ hasText: 'third@stagepin.local' })).toHaveCount(0);
  await join.setViewportSize({ width: 320, height: 640 });
  expect(await share.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await expect.poll(async () => (await share.boundingBox())!.x).toBeGreaterThanOrEqual(8);
  await shot(join, 'dashboard-share-320');
  await join.setViewportSize({ width: 1280, height: 800 });
  await join.keyboard.press('Escape');

  // The link worked once.
  await join.goto(`${DASHBOARD}/projects`);
  await expect(join.getByText(/^Shared by /)).toBeVisible();
  await shot(join, 'projects-shared');
  // One site: nothing to search or to tell apart yet.
  await expect(join.getByRole('article', { name: 'Plain fixture' })).toBeVisible();
  await expect(join.getByRole('searchbox', { name: 'Search sites' })).toHaveCount(0);
  await expect(join.getByRole('group', { name: 'Show' })).toHaveCount(0);
  await join.close();
});

test('the developer resolves in the widget and everyone sees who did it', async () => {
  const site = await teammate.newPage();
  await widgetSignIn(site, '/plain/');
  number = await commentOn(site, site.getByRole('button', { name: 'Get started' }), 'Team: please fix the spacing');
  const thread = await openThread(site, number);
  await thread.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(thread).toHaveCount(0);
  await showPanel(site);
  const card = site.getByRole('article', { name: `Comment ${number}` });
  await expect(card.getByTitle('Resolved')).toBeVisible();
  await expect(await openThread(site, number)).toContainText('Resolved by teammate');
  await shot(site, 'widget-resolved-by');
  await site.close();

  const dash = await owner.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await dash.getByRole('group', { name: 'Status' }).getByRole('button', { name: 'Resolved' }).click();
  const row = dash.getByRole('row', { name: `Open comment ${number}` });
  await expect(row).toContainText(/Resolved\s*by teammate/);
  await shot(dash, 'dashboard-resolved-by');
  await row.click();
  const sheet = dash.getByRole('dialog', { name: `Comment #${number}` });
  await expect(sheet).toContainText('Resolved by teammate');
  await shot(dash, 'sheet-resolved-by');
  await dash.close();
});

test('a used link does not let a second person in', async ({ browser }) => {
  const other = await browser.newContext();
  const page = await other.newPage();
  await page.goto(inviteUrl);
  await expect(page.getByText('This invite link was already used. Ask for a new one.')).toBeVisible();
  await other.close();
});

test('the owner replaces the link and removes a person', async () => {
  const page = await owner.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('button', { name: 'Share this site' }).click();
  const share = page.getByRole('dialog', { name: /^Share/ });
  const copied = async () => {
    await share.getByRole('button', { name: 'Copy link' }).click();
    await expect(share.getByRole('button', { name: 'Copied' })).toBeVisible();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  const before = await copied();
  await share.getByRole('button', { name: 'Anyone with the link: can comment' }).click();
  await page.getByRole('menuitem', { name: 'Replace link' }).click();
  await shot(page, 'replace-link');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Replace link' }).click();
  await expect(page.getByText('The link was replaced. Copy the new one.')).toBeVisible();
  expect(await copied()).not.toBe(before);

  // Full access opens the setup to the teammate; taken back, it closes again.
  await share.getByRole('button', { name: 'teammate: member' }).click();
  await expect(page.getByRole('menuitemradio', { name: /^member/ })).toBeChecked();
  await shot(page, 'access-menu');
  await page.getByRole('menuitemradio', { name: /^full access/ }).click();
  await expect(page.getByText('teammate has full access now')).toBeVisible();
  await expect(share.getByRole('button', { name: 'teammate: full access' })).toBeVisible();
  const theirs = await teammate.newPage();
  await theirs.goto(`${DASHBOARD}/projects`);
  await theirs.getByRole('link', { name: 'Plain fixture' }).click();
  await theirs.getByRole('link', { name: 'Settings' }).first().click();
  await expect(theirs.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(theirs.getByRole('heading', { name: 'General' })).toBeVisible();
  // Archiving stays with the owner.
  await expect(theirs.getByRole('button', { name: /Archive/ })).toHaveCount(0);
  await shot(theirs, 'full-access-settings');
  await theirs.getByRole('button', { name: 'Share this site' }).click();
  await expect(theirs.getByRole('dialog').getByRole('button', { name: 'Anyone with the link: can comment' })).toBeVisible();
  await expect(theirs.getByRole('dialog').getByRole('button', { name: /: owner$/ })).toHaveCount(0);
  await shot(theirs, 'full-access-share');
  await theirs.close();
  await share.getByRole('button', { name: 'teammate: full access' }).click();
  await page.getByRole('menuitemradio', { name: /^member/ }).click();
  await expect(page.getByText('teammate is a member now')).toBeVisible();

  await share.getByRole('button', { name: 'teammate: member' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('teammate was removed')).toBeVisible();
  await expect(share.getByRole('list', { name: 'Who has access' })).not.toContainText('teammate');
  await page.close();
});
