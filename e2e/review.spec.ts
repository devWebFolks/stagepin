import { expect, test, type BrowserContext } from '@playwright/test';
import { API, createReviewLink, revokeReviewLink, DASHBOARD, DEV_EMAIL, expectPinOn, lastPinNumber, magicLinkFor, PROJECT_KEY, STAGING, center, widgetRoot, pickMode, commentMode, showPanel, modeSwitch } from './helpers';

// M0 + M1 acceptance, run in order on one fresh database:
// - a member signs in, sees the setup, creates a review link;
// - a fresh browser with the link comments after entering only a name; the pin survives
//   reload and a 390 px viewport;
// - without a session the widget renders nothing;
// - a revoked link returns link_revoked and the guest loses the widget;
// - a member signs in to the widget through the dashboard popup;
// - a host outside allowed_hosts is rejected.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let reviewUrl = '';
let danaPin = 0;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
});

test.afterAll(async () => {
  await member.close();
});

test('member signs in, sees the setup and creates a review link', async () => {
  const page = await member.newPage();
  await page.goto(DASHBOARD);
  await page.getByLabel('Email').fill(DEV_EMAIL);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.goto(await magicLinkFor(DEV_EMAIL));
  await expect(page.getByRole('heading', { name: 'Sites', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Plain fixture' }).click();

  await page.getByRole('link', { name: 'Installation' }).click();
  await expect(page.getByTestId('snippet')).toContainText(`data-project="${PROJECT_KEY}"`);
  await expect(page.getByTestId('hosts')).toContainText('localhost');
  // The check opens https://<address>/; the fixture is served on a port and a path, so it is sent there.
  await page.route('**/install-check', (route) => route.continue({ postData: JSON.stringify({ url: `${STAGING}/plain/` }) }));
  await page.getByRole('button', { name: /^Check (installation|again)$/ }).click();
  await expect(page.getByText(/^The code is on /)).toBeVisible();
  await expect(page.getByText('Not installed yet')).toHaveCount(0);
  await page.unroute('**/install-check');

  // The name opens the site, with the same link as Copy link here and in Share.
  const name = page.getByRole('main').getByRole('link', { name: 'Plain fixture' });
  await expect(name).toHaveAttribute('href', /^http:\/\/localhost:5173\/\?review=[A-Za-z0-9_-]{43}$/);
  await expect(name).toHaveAttribute('target', '_blank');
  // The link opens the first staging host's home page; the fixture is served on a port and path.
  const opens = await name.getAttribute('href');
  const token = new URL(opens!).searchParams.get('review');
  const copy = page.getByRole('main').getByRole('button', { name: 'Copy link' });
  const width = (await copy.boundingBox())!.width;
  await copy.click();
  const copied = page.getByRole('main').getByRole('button', { name: 'Copied' });
  expect((await copied.boundingBox())!.width).toBe(width);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/site-header.png` });
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(opens);

  // On a phone the people are still there: they are the only way into Share.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: 740 });
  await expect(page.getByRole('button', { name: 'Share this site' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/site-header-phone.png` });
  await page.setViewportSize(size);
  await page.getByRole('button', { name: 'Share this site' }).click();
  await page.getByRole('dialog', { name: /^Share/ }).getByRole('button', { name: 'Copy link' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${DASHBOARD}/?review=${token}`);
  reviewUrl = `${STAGING}/plain/?review=${token}`;
  expect(new URL(reviewUrl).searchParams.get('review')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await page.close();
});

test('a new project shows the steps until the widget starts on its staging host', async () => {
  test.setTimeout(60_000);
  const page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('button', { name: 'New site' }).click();
  await page.getByLabel('Site name').fill('Fresh site');
  await page.getByLabel('URL address').fill('https://localhost/');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'I’ll do it later' }).click();

  await expect(page.getByRole('heading', { name: '3 steps to the first comment' })).toBeVisible();
  await expect(page.getByText('Not installed yet')).toBeVisible();
  await expect(page.getByTestId('hosts')).toContainText('localhost');
  // Nothing to open or share before the widget works.
  const actions = page.getByRole('main').getByRole('button', { name: /^(Copy link|Share this site)$/ });
  await expect(actions).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/first-steps.png`, fullPage: true });
  // The step only shows the address: no way to remove it here.
  await expect(page.getByRole('button', { name: 'Remove localhost' })).toHaveCount(0);

  // The widget's own start is enough; nobody presses Check.
  const key = /data-project="([^"]+)"/.exec(await page.getByTestId('snippet').innerText())?.[1];
  const boot = await page.request.post(`${API}/v1/widget/boot`, { headers: { Origin: STAGING }, data: { projectKey: key } });
  expect(boot.status()).toBe(200);
  // The page asks every 30 seconds.
  await expect(page.getByText('No comments yet')).toBeVisible({ timeout: 35_000 });
  await expect(page.getByText('Not installed yet')).toHaveCount(0);
  await expect(page.getByTestId('snippet')).toHaveCount(0);
  await expect(actions).toHaveCount(2);

  // The old addresses of the Sharing and Team tabs open the same thing.
  const site = page.url();
  for (const old of ['team', 'links']) {
    await page.goto(`${site}/${old}`);
    await expect(page.getByRole('dialog', { name: /^Share/ }).getByRole('button', { name: 'Copy link' })).toBeVisible();
  }

  // Archive and restore from Settings.
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Archive site' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive site' }).click();
  await expect(page.getByText('Archived, the widget is off')).toBeVisible();
  await page.getByRole('button', { name: 'Restore site' }).click();
  await expect(page.getByText('Archived, the widget is off')).toHaveCount(0);
  await page.close();
});

test('a guest gives a name and an email, then comments; the pin survives reload and 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(reviewUrl);

  const toolbar = page.getByRole('toolbar', { name: 'Review' });
  await expect(toolbar).toBeVisible();
  // The review token is removed from the address bar.
  expect(new URL(page.url()).searchParams.has('review')).toBe(false);

  // The link shows the site as it is. Turning Comment mode on brings one hint on how to comment.
  const hint = page.getByText('Click anything to leave a comment');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await expect(hint).toHaveCount(0);

  // The switch first asks who this is; closing the question leaves the site as it was.
  await modeSwitch(page).click();
  const join = page.getByRole('dialog', { name: 'Continue as guest' });
  await expect(join.getByLabel('Your name')).toBeFocused();
  // The client sees the agency's brand, not the product's.
  const logo = join.getByRole('img', { name: 'WebFolks' });
  await expect.poll(() => logo.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(join).not.toContainText('bitmorepop');
  await page.keyboard.press('Escape');
  await expect(join).toHaveCount(0);
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');

  // Name and email both come first: the email makes Dana one client on any device.
  await page.keyboard.press('c');
  await join.getByLabel('Your name').fill('Dana');
  await expect(join.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await join.getByLabel('Email').fill('dana@client.example');
  await page.keyboard.press('Enter');
  await expect(join).toHaveCount(0);
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await expect(hint).toBeVisible();
  // The mode stays on a reload, but opening the link again starts from the site.
  await page.reload();
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await page.goto(reviewUrl);
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');

  await pickMode(page);
  const target = page.locator('#get-started');
  const { box } = await center(target);
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await expect(page.locator('#clicks')).toHaveText('0'); // the site's own click is prevented

  await expect(page.getByLabel('Your name')).toHaveCount(0); // asked once
  await page.getByRole('textbox', { name: 'Comment' }).fill('Make this button bigger');
  await page.getByRole('button', { name: 'Post' }).click();
  await expect(page.locator('.composer')).toHaveCount(0);

  // After the first comment the hint is gone for good.
  await expect(hint).toHaveCount(0);

  danaPin = await lastPinNumber(page);
  const pin = page.locator(`[data-pin-number="${danaPin}"]`);
  await expectPinOn(page, pin, target);

  await page.reload();
  await expectPinOn(page, pin, target);
  await expect(hint).toHaveCount(0);

  // The pin's tip stays on the clicked spot, not on the corner of the element.
  const pinBox = (await center(pin)).box;
  const button = (await center(target)).box;
  expect(Math.abs(pinBox.x - (button.x + button.width * 0.3))).toBeLessThanOrEqual(1);
  expect(Math.abs(pinBox.y + pinBox.height - (button.y + button.height * 0.5))).toBeLessThanOrEqual(1);

  // C turns Comment mode off and on.
  await page.keyboard.press('c');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('c');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');

  await page.setViewportSize({ width: 390, height: 844 });
  await target.scrollIntoViewIfNeeded();
  await expectPinOn(page, pin, target);

  // The name and email are remembered: the next comment asks for neither, and says who posts.
  await page.setViewportSize({ width: 1280, height: 800 });
  await pickMode(page);
  const demo = await center(page.getByRole('button', { name: 'Book a demo' }));
  await page.mouse.click(demo.x, demo.y);
  await expect(page.getByLabel('Your name')).toHaveCount(0);
  await expect(page.locator('.composer')).toContainText('Commenting as Dana');
  await page.keyboard.press('Escape');

  await showPanel(page);
  await expect(page.getByRole('complementary', { name: 'Comments' })).toContainText('Dana');
});

test('without a session the widget renders nothing and calls nobody, and can still be asked to sign in', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const apiCalls: string[] = [];
  page.on('request', (req) => {
    if (req.url().startsWith(API) && req.method() !== 'OPTIONS') apiCalls.push(new URL(req.url()).pathname);
  });
  await page.goto('/plain/');
  await page.waitForLoadState('networkidle');
  await expect(widgetRoot(page)).toHaveCount(0);
  expect(apiCalls).toEqual([]);
  const popup = page.waitForEvent('popup');
  await page.evaluate(() => window.__stagepin!.signIn());
  expect((await popup).url()).toContain(`${DASHBOARD}/widget-auth`);
  expect(apiCalls).toEqual(['/v1/widget/boot']);
  await context.close();
});

// A 1x1 PNG for the profile picture.
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('a member signs in to the widget through the dashboard popup', async () => {
  const page = await member.newPage();
  await page.goto('/plain/?stagepin=signin');
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Sign in to bitmorepop' }).click();
  const popup = await popupPromise;
  expect(popup.url()).toContain(`${DASHBOARD}/widget-auth`);
  await popup.waitForEvent('close');

  await commentMode(page);
  await expectPinOn(page, page.locator(`[data-pin-number="${danaPin}"]`), page.locator('#get-started'));
  await page.close();
});

test('a member sets a profile; the site greets them by name and shows their avatar', async () => {
  const page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('button', { name: /^Account,/ }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await page.getByLabel('Name').fill('Alex Lebid');
  await page.getByLabel('Upload a picture').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(PNG_BASE64, 'base64') });
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('button', { name: /^Account,/ })).toContainText('Alex Lebid');

  await page.close();

  const site = await member.newPage();
  await site.goto('/plain/');
  // Forget everything the widget stored, like a fresh or private window.
  await site.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('stagepin:')).forEach((k) => localStorage.removeItem(k)));
  await site.goto('/plain/?stagepin=signin');
  const signIn = site.getByRole('button', { name: 'Sign in to bitmorepop' });
  await expect(signIn).toBeVisible();
  await expect(site.getByRole('toolbar', { name: 'Review' })).toHaveCount(0);
  let popupPromise = site.waitForEvent('popup');
  await signIn.click();
  await (await popupPromise).waitForEvent('close');

  // Once the session ends, the same browser greets the member by name and picture.
  await site.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('stagepin:session')).forEach((k) => localStorage.removeItem(k)));
  await site.goto('/plain/?stagepin=signin');
  const button = site.getByRole('button', { name: 'Continue as Alex Lebid' });
  await expect(button).toBeVisible();
  await expect(button.locator('img.avatar')).toBeVisible();
  popupPromise = site.waitForEvent('popup');
  await button.click();
  await (await popupPromise).waitForEvent('close');

  // The reply field shows the member's picture straight after sign-in.
  await commentMode(site);
  await site.locator(`[data-pin-number="${danaPin}"]`).click();
  await expect(site.locator('.reply-box img.avatar')).toBeVisible();
  await site.close();
});

test('Share opens ready: one link, there with the site, its people loaded with the page', async () => {
  const page = await member.newPage();
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/review-links') && r.method() !== 'OPTIONS') asked.push(r.method());
  });
  const loaded = page.waitForResponse((r) => r.url().endsWith('/team') && r.request().method() === 'GET');
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await loaded;
  await expect(page.getByRole('button', { name: 'Share this site' })).toBeVisible();
  // From here on the API does not answer: the dialog shows what is there already.
  await page.route(/\/v1\/projects\/[^/]+\/(team|review-links)$/, () => undefined);
  const token = new URL(reviewUrl).searchParams.get('review')!;
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Share this site' }).click();
    const share = page.getByRole('dialog', { name: /^Share/ });
    await share.getByRole('button', { name: 'Copy link' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${DASHBOARD}/?review=${token}`);
    await expect(share.getByRole('list', { name: 'Who has access' })).toContainText('owner');
    await expect(share).not.toContainText('Dana');
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);
  }
  expect(asked).toEqual([]);
  await page.close();
});

test('a revoked link returns link_revoked and the guest loses the widget', async ({ browser }) => {
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(reviewUrl);
  await expect(guestPage.getByRole('toolbar', { name: 'Review' })).toBeVisible();
  await revokeReviewLink(member, reviewUrl);

  await guestPage.reload();
  await guestPage.waitForLoadState('networkidle');
  await expect(widgetRoot(guestPage)).toHaveCount(0);

  const token = new URL(reviewUrl).searchParams.get('review');
  const res = await guestPage.request.post(`${API}/v1/guest/session`, {
    headers: { Origin: STAGING },
    data: { projectKey: PROJECT_KEY, reviewToken: token },
  });
  expect(res.status()).toBe(401);
  expect((await res.json()).error.code).toBe('link_revoked');
  await guest.close();
});

// Production, or any host that is not in the project's staging hosts: the snippet may be
// left in the page by mistake, and it must do nothing there, even when the visitor
// arrives with a valid review link or asks for the sign-in prompt.
test('on a host that is not a staging host the script changes nothing on the page', async ({ browser }) => {
  const reviewUrl = new URL(await createReviewLink(member));
  const reviewToken = reviewUrl.searchParams.get('review');
  expect(reviewToken).toBeTruthy();

  const context = await browser.newContext();
  const page = await context.newPage();
  const apiPaths = new Set<string>();
  const allowedOrigins: (string | undefined)[] = [];
  page.on('request', (req) => {
    if (req.url().startsWith(API)) apiPaths.add(new URL(req.url()).pathname);
  });
  page.on('response', (res) => {
    if (res.url().startsWith(API)) allowedOrigins.push(res.headers()['access-control-allow-origin']);
  });
  // *.localhost resolves to this machine, and prod.localhost is not an allowed host.
  const url = `http://prod.localhost:5174/plain/?review=${reviewToken}&stagepin=signin`;
  await page.goto(url);
  await page.waitForLoadState('networkidle');

  await expect(widgetRoot(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign in to bitmorepop' })).toHaveCount(0);
  // The only thing sent is the boot check, and the API never opens CORS for this host,
  // so the browser blocks it and the script stops there.
  expect([...apiPaths]).toEqual(['/v1/widget/boot']);
  expect(allowedOrigins.filter(Boolean)).toEqual([]);
  // Nothing was touched: the URL is as it was and no session was stored.
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('stagepin')))).toEqual([]);
  await context.close();
});

test('a host outside allowed_hosts is rejected', async ({ request }) => {
  const res = await request.post(`${API}/v1/widget/boot`, {
    headers: { Origin: 'https://production.example.com' },
    data: { projectKey: PROJECT_KEY },
  });
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('host_not_allowed');
});
