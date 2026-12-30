import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, commentOn, commentsButton, DASHBOARD, DEV_EMAIL, modeSwitch, openThread, pickMode, signInDashboard, STAGING, widgetRoot } from './helpers';

// The Chrome extension on a page without the head script, whose policy blocks foreign
// scripts, requests and images (see /strict/ in serve.mjs).

const EXTENSION = resolve('apps/extension/.test');
const SITE = `${STAGING}/strict/`;

let context: BrowserContext;
let page: Page;
let extensionId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'stagepin-ext-')), {
    channel: 'chromium', // the headless shell has no extensions
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
  page = await context.newPage();
  await page.goto(SITE);
});

test.afterAll(() => context.close());

/** The popup as a page of its own, told which tab it belongs to. */
async function popup(on: Page): Promise<Page> {
  const worker = context.serviceWorkers()[0]!;
  const tabId = await worker.evaluate(async (url) => {
    const { chrome } = globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id: number; url?: string }[]> } } };
    return (await chrome.tabs.query({})).find((t) => t.url === url)!.id;
  }, on.url());
  const view = await context.newPage();
  await view.setViewportSize({ width: 320, height: 420 });
  await view.goto(`chrome-extension://${extensionId}/popup.html#${tabId}`);
  await expect(view.getByRole('heading', { level: 1 })).toBeVisible();
  return view;
}

const click = async (view: Page, name: string) => {
  const closed = view.waitForEvent('close');
  await view.getByRole('button', { name }).click();
  await closed;
};

test('asks to sign in first, and leaves the site alone', async () => {
  const view = await popup(page);
  await expect(view.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await view.close();
  await expect(widgetRoot(page)).toHaveCount(0);
});

test('knows the sites of whoever signs in to the dashboard, and turns comments on', async () => {
  await signInDashboard(context, DEV_EMAIL);
  const dashboard = await context.newPage();
  await dashboard.goto(`${DASHBOARD}/projects`);
  await expect(dashboard.locator('html')).toHaveAttribute('data-stagepin-extension', /^\d/);

  const view = await popup(page);
  await expect(view.getByRole('heading', { name: 'Plain fixture' })).toBeVisible();
  await click(view, 'Turn on comments');
  // No reload: the widget starts on the page that is open.
  await expect(page.getByRole('button', { name: 'Sign in to bitmorepop' })).toBeVisible();
  await dashboard.close();
});

test('signs in and comments in spite of the policy of the page, with a screenshot', async () => {
  const auth = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Sign in to bitmorepop' }).click();
  await (await auth).waitForEvent('close');
  await expect(modeSwitch(page)).toBeVisible();

  // The screenshot follows the comment in the background.
  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  const number = await commentOn(page, page.getByRole('button', { name: 'Get started' }), 'Left through the extension');
  expect((await attached).ok()).toBe(true);
  await expect(page.locator(`[data-pin-number="${number}"]`)).toBeVisible();
  // The screenshot shows through a blob: address, which the policy does not list.
  const thread = await openThread(page, number);
  await expect(thread.getByText('Left through the extension')).toBeVisible();
  await thread.getByText('Details').click();
  const image = thread.getByRole('img', { name: 'Screenshot attached to the comment' });
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
});

test('stays on after a reload and on the next page', async () => {
  await page.reload();
  await expect(modeSwitch(page)).toBeVisible();
  await page.goto(`${SITE}pricing.html`);
  await expect(modeSwitch(page)).toBeVisible();
});

test('follows navigation without a page load', async () => {
  await page.goto(SITE);
  await expect(page.locator('[data-pin-number]').first()).toBeVisible();
  const list = page.waitForResponse((r) => r.url().includes('path=%2Fstrict%2Felsewhere'));
  await page.evaluate(() => history.pushState(null, '', '/strict/elsewhere'));
  expect((await list).ok()).toBe(true);
  await expect(page.locator('[data-pin-number]')).toHaveCount(0);
});

test('Share invites the team and offers no link that would open a bare site', async () => {
  await page.goto(SITE);
  await pickMode(page);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const share = page.getByRole('dialog', { name: 'Share' });
  await expect(share.getByRole('textbox', { name: 'Emails to invite' })).toBeVisible();
  await expect(share.getByText('Comments here show only to your team')).toBeVisible();
  await expect(share.getByText('Anyone with the link')).toHaveCount(0);
  await expect(share.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('the Responsive view gets its own widget inside the frame', async () => {
  await page.getByRole('button', { name: 'Responsive', exact: true }).click();
  await expect(page.frameLocator('iframe[name="stagepin-responsive"]').locator('[data-pin-number]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Responsive', exact: true }).click();
});

test('stays away from a page that has the head script', async () => {
  const other = await context.newPage();
  await other.goto(`${STAGING}/plain/`);
  const view = await popup(other);
  await expect(view.getByRole('heading', { name: 'bitmorepop is already here' })).toBeVisible();
  await view.close();
  await expect(widgetRoot(other)).toHaveCount(1); // the session of this site is shared with the script
  await other.close();
});

test('turns off, and the page is clean again', async () => {
  const view = await popup(page);
  await expect(view.getByText('Comments are on')).toBeVisible();
  const loaded = page.waitForEvent('load');
  await click(view, 'Turn off');
  await loaded;
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(widgetRoot(page)).toHaveCount(0);
  await expect(commentsButton(page)).toHaveCount(0);
});

test('a site added with the extension is turned on from the popup, and the dashboard notices', async () => {
  const dashboard = await context.newPage();
  await dashboard.goto(`${DASHBOARD}/projects`);
  await dashboard.getByRole('button', { name: 'New site' }).click();
  const dialog = dashboard.getByRole('dialog', { name: 'Add a site' });
  await dialog.getByLabel('Site name').fill('No code here');
  // One page, not a folder: a slash after it would be a 404.
  await dialog.getByLabel('URL address').fill(`${SITE}pricing.html`);
  await dialog.getByRole('radio', { name: /Chrome extension/ }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  // The extension is in this browser already, so there is nothing to download.
  const setup = dashboard.getByRole('dialog', { name: 'Turn on the extension' });
  await expect(setup.getByText('The extension is in this browser.')).toBeVisible();
  await expect(setup.getByRole('link', { name: 'Download extension' })).toHaveCount(0);

  const [site] = await Promise.all([context.waitForEvent('page'), setup.getByRole('link', { name: /^Open localhost/ }).click()]);
  await site.waitForURL(/\/strict\/pricing\.html\?/);
  // Leaving the dashboard hands the new site over. Tabs here never count as hidden, so say it.
  await dashboard.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const view = await popup(site);
  await expect(view.getByRole('heading', { name: 'No code here' })).toBeVisible();
  await click(view, 'Turn on comments');
  // The site's own link brought the owner here, so there is no second sign-in.
  await expect(modeSwitch(site)).toBeVisible();

  await dashboard.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const done = dashboard.getByRole('dialog', { name: 'Comments are on' });
  await expect(done).toBeVisible();
  await done.getByRole('button', { name: 'Go to the site' }).click();
  await expect(dashboard.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await site.close();
  await dashboard.close();
});

test('forgets the list after signing out of the dashboard', async () => {
  const dashboard = await context.newPage();
  await dashboard.goto(`${DASHBOARD}/projects`);
  await dashboard.evaluate(() => localStorage.removeItem('stagepin:dashboard-session'));
  await dashboard.reload();
  await expect
    .poll(() =>
      context.serviceWorkers()[0]!.evaluate(async () => {
        const { chrome } = globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<{ sites: unknown }> } } } };
        return (await chrome.storage.local.get('sites')).sites;
      }),
    )
    .toBeNull();
  await dashboard.close();
});
