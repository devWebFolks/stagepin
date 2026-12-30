import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, DASHBOARD, signInDashboard } from './helpers';

// The Free plan as a person meets it, and the way to Unlimited: the request, the email with the
// link, the approval. SHOTS=<dir> also saves screenshots for review.

test.describe.configure({ mode: 'serial' });

const EMAIL = 'free@stagepin.local';
const MAIL_LOG = fileURLToPath(new URL('../apps/api/.test/mail-8787.log', import.meta.url));
let member: BrowserContext;
let page: Page;

async function shot(name: string, on = page) {
  if (process.env.SHOTS) await on.screenshot({ fullPage: true, path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
}
const noSidewaysScroll = async () =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
const nav = () => page.getByRole('navigation', { name: 'Main' });
const newSite = () => page.getByRole('button', { name: 'New site' }).click();
const limit = () => page.getByRole('dialog', { name: 'Free includes 1 active site' });

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await signInDashboard(member, EMAIL, '203.0.113.95');
  // Everyone else in the tests is on Unlimited, see TEST_PLANS in apps/api/src/runtime/node.ts.
  const res = await member.request.post(`${API}/test/plan`, { data: { email: EMAIL, plan: 'free' } });
  expect(res.status()).toBe(204);
  page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
});
test.afterAll(() => member.close());

test('a site on Free is added with the code only', async () => {
  await newSite();
  const dialog = page.getByRole('dialog', { name: 'Add a site' });
  await expect(dialog.getByRole('radio', { name: /Code snippet/ })).toBeEnabled();
  for (const name of [/Chrome extension/, /Upload the site/]) {
    await expect(dialog.getByRole('radio', { name })).toBeDisabled();
    await expect(dialog.locator('label').filter({ hasText: name })).toContainText('Unlimited');
  }
  await shot('free-add');
  await dialog.getByLabel('Site name').fill('First');
  await dialog.getByLabel('URL address').fill('first.example.com');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'I’ll do it later' }).click();
  // Neither the first steps nor Installation offer the extension.
  await expect(page.getByRole('heading', { name: '3 steps to the first comment' })).toBeVisible();
  await expect(page.getByText('Chrome extension')).toHaveCount(0);
  await page.getByRole('link', { name: 'Installation' }).click();
  await expect(page.getByRole('heading', { name: 'Code snippet' })).toBeVisible();
  await expect(page.getByText('Chrome extension')).toHaveCount(0);

  // Nowhere to keep recordings on Free: the row leads to the request instead.
  await page.getByRole('link', { name: 'Settings' }).last().click();
  await expect(page.getByText('Part of the Unlimited plan.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toHaveCount(0);
  await shot('free-drive');
  await page.getByRole('button', { name: 'Request access' }).click();
  await expect(page.getByRole('dialog', { name: 'Request Unlimited' })).toBeVisible();
  await expect(page).toHaveURL(`${DASHBOARD}/plan`);
});

test('a second site is not added, and not restored either', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await expect(page.getByRole('article', { name: 'First' })).toBeVisible();
  await newSite();
  await expect(limit()).toBeVisible();
  await shot('free-limit');
  await limit().getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Actions for First' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await page.getByRole('button', { name: 'Archive site' }).click();
  await expect(page.getByRole('heading', { name: 'Start by adding your first site' })).toBeVisible();
  await newSite();
  const dialog = page.getByRole('dialog', { name: 'Add a site' });
  await dialog.getByLabel('Site name').fill('Second');
  await dialog.getByLabel('URL address').fill('second.example.com');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  // The place is taken now, and the popup goes on with its second step all the same.
  await expect(page.getByRole('heading', { name: 'Paste the code' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('article', { name: 'Second' })).toBeVisible();

  await nav().getByRole('link', { name: 'Archive' }).click();
  await page.getByRole('button', { name: 'Restore First' }).click();
  await expect(limit()).toBeVisible();
});

test('the request goes from the popup to the plan page, and is sent once', async () => {
  await limit().getByRole('button', { name: 'Request access' }).click();
  const dialog = page.getByRole('dialog', { name: 'Request Unlimited' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(`${DASHBOARD}/plan`);
  await shot('request');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await shot('free');
  await page.getByRole('button', { name: 'Request access' }).click();
  await dialog.getByLabel(/What will you use/).fill('Five client sites at once');
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText(/^Requested on /)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request access' })).toHaveCount(0);
  await expect(page.getByRole('progressbar', { name: 'Active sites: 1 of 1' })).toBeVisible();
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await noSidewaysScroll();
    await shot(`free-sent-${width}`);
  }
});

test('the link in the email approves it, without signing in', async ({ browser }) => {
  const sent = readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes('to=plans@example.com ') && l.includes('free asks for Unlimited'));
  expect(sent).toHaveLength(1);
  const link = sent[0]!.match(/http\S+\/approve-plan#token=[\w-]+/)![0];
  const owner = await browser.newContext();
  const approval = await owner.newPage();
  await approval.goto(link);
  await expect(approval.getByRole('heading', { name: 'Give free Unlimited?' })).toBeVisible();
  await expect(approval).toHaveURL(`${DASHBOARD}/approve-plan`);
  await expect(approval.getByText('Five client sites at once')).toBeVisible();
  await expect(approval.getByText('1 site, 1 person, 0 comments')).toBeVisible();
  await shot('approve', approval);
  await approval.getByRole('button', { name: 'Approve access' }).click();
  await expect(approval.getByRole('heading', { name: 'Access approved' })).toBeVisible();
  await shot('approved', approval);
  // A blank page between, so that the same address loads anew.
  await approval.goto('about:blank');
  await approval.goto(link);
  await expect(approval.getByRole('heading', { name: 'Access approved' })).toBeVisible();
  await approval.goto('about:blank');
  await approval.goto(`${DASHBOARD}/approve-plan#token=wrong`);
  await expect(approval.getByRole('heading', { name: 'This link is not valid' })).toBeVisible();
  await owner.close();
});

test('on Unlimited everything is open', async () => {
  await page.goto(`${DASHBOARD}/billing`); // the old address still works
  await expect(page.getByText(/^Open since /)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Free plan limits' })).toHaveCount(0);
  await shot('unlimited');
  await nav().getByRole('link', { name: 'Archive' }).click();
  await page.getByRole('button', { name: 'Restore First' }).click();
  await expect(page.getByText('First is back in Sites')).toBeVisible();
  await nav().getByRole('link', { name: 'Sites' }).click();
  await page.getByRole('article', { name: 'First' }).getByRole('link').first().click();
  await page.getByRole('link', { name: 'Settings' }).last().click();
  await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
  await page.getByRole('link', { name: 'All sites', exact: true }).click();
  await newSite();
  const dialog = page.getByRole('dialog', { name: 'Add a site' });
  for (const name of [/Chrome extension/, /Upload the site/]) await expect(dialog.getByRole('radio', { name })).toBeEnabled();
});
