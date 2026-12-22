import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { commentOn, DASHBOARD, DEV_EMAIL, openThread, pickFilter, showPanel, signInDashboard, widgetSignIn } from './helpers';

// Invites: the owner creates a one-time link in the Team tab, a developer joins the one
// project with it, invites by email from Share, works in the widget, and everyone sees who resolved a thread.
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
  owner = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  teammate = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  owner.setDefaultTimeout(8000);
  teammate.setDefaultTimeout(8000);
  await signInDashboard(owner, DEV_EMAIL, IP);
});

test.afterAll(async () => {
  await owner.close();
  await teammate.close();
});

test('the owner creates a one-time invite link in the Team tab', async () => {
  const page = await owner.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('link', { name: 'Team' }).click();
  await expect(page.getByRole('heading', { name: 'People on this site' })).toBeVisible();
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = page.getByRole('textbox', { name: 'Invite link' }).first();
  await expect(link).toHaveValue(/\/invite\/[A-Za-z0-9_-]{43}$/);
  inviteUrl = await link.inputValue();
  await shot(page, 'team-owner');
  await page.close();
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
  await join.getByRole('link', { name: 'Team' }).click();
  await expect(join.getByRole('button', { name: 'Create invite link' })).toHaveCount(0);
  await expect(join.getByRole('main').getByRole('listitem').filter({ hasText: TEAMMATE })).toContainText('Member');
  await shot(join, 'team-member');
  // Share is where a member invites: by email.
  await join.getByRole('button', { name: 'Share' }).click();
  const share = join.getByRole('dialog', { name: /^Share/ });
  await share.getByLabel('Invite to the team').fill('third@stagepin.local');
  await share.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(join.getByText('Invite sent to third@stagepin.local')).toBeVisible();
  const team = share.getByRole('list', { name: 'Team' });
  await expect(team.getByRole('listitem').filter({ hasText: DEV_EMAIL })).toContainText('Owner');
  await expect(team.getByRole('listitem').filter({ hasText: 'third@stagepin.local' })).toContainText('Invited');
  await expect(share.getByTestId('main-link')).toHaveValue(/[?&]review=/);
  await shot(join, 'dashboard-share');
  await share.getByRole('button', { name: 'Revoke the invite to third@stagepin.local' }).click();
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
  // Their own sites and the ones they were invited to can be told apart.
  const show = join.getByRole('group', { name: 'Show' });
  await show.getByRole('button', { name: 'Created by me' }).click();
  await expect(join.getByText('You have not added a site yet')).toBeVisible();
  await show.getByRole('button', { name: 'Shared with me' }).click();
  await expect(join.getByRole('article', { name: 'Plain fixture' })).toBeVisible();
  await expect(show.locator('[aria-pressed=true]')).toHaveText('Shared with me');
  await shot(join, 'sites-shared-with-me');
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
  await pickFilter(site, 'Show resolved comments');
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
  await expect(row).toContainText('Resolved by teammate');
  await shot(dash, 'dashboard-resolved-by');
  await row.click();
  const sheet = dash.getByRole('dialog', { name: `Comment #${number}` });
  await expect(sheet).toContainText('Resolved by teammate');
  await shot(dash, 'sheet-resolved-by');
  await dash.close();
});

test('a used link does not let a second person in', async ({ browser }) => {
  const other = await browser.newContext();
  await signInDashboard(other, 'second@stagepin.local', IP);
  const page = await other.newPage();
  await page.goto(inviteUrl);
  await expect(page.getByText('This invite link was already used. Ask for a new one.')).toBeVisible();
  await other.close();
});
