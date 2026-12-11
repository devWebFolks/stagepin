import { expect, test, type BrowserContext } from '@playwright/test';
import { API, createReviewLink, DASHBOARD, DEV_EMAIL, expectPinOn, lastPinNumber, magicLinkFor, PROJECT_KEY, STAGING, center, widgetRoot, pickMode, commentMode, showPanel, modeSwitch } from './helpers';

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
  member = await browser.newContext();
});

test.afterAll(async () => {
  await member.close();
});

test('member signs in, sees the setup and creates a review link', async () => {
  const page = await member.newPage();
  await page.goto(DASHBOARD);
  await page.getByLabel('Email').fill(DEV_EMAIL);
  await page.getByRole('button', { name: 'Send sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  await page.goto(await magicLinkFor(DEV_EMAIL));
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  await page.getByRole('link', { name: 'Plain fixture' }).click();

  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByTestId('snippet')).toContainText(`data-project="${PROJECT_KEY}"`);
  await expect(page.getByTestId('hosts')).toContainText('localhost');
  await page.getByLabel('Staging page URL').fill(`${STAGING}/plain/`);
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText(/^Installed, last seen/)).toBeVisible();

  // Open site goes to staging with the team's sign-in.
  await page.getByRole('button', { name: 'Open site' }).click();
  await expect(page.getByRole('menuitem', { name: 'localhost' })).toHaveAttribute('href', 'https://localhost/?pindrop=signin');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Share' }).click();
  // The project's link is made on first visit.
  await expect(page.getByTestId('main-link')).toHaveValue(/[?&]review=[A-Za-z0-9_-]{43}/);
  // The link opens the first staging host's home page; the fixture is served on a port and path.
  const token = new URL(await page.getByTestId('main-link').inputValue()).searchParams.get('review');
  reviewUrl = `${STAGING}/plain/?review=${token}`;
  expect(new URL(reviewUrl).searchParams.get('review')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await page.close();
});

test('a new project shows the steps until the widget starts on its staging host', async () => {
  const page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Project name').fill('Fresh site');
  await page.getByRole('button', { name: 'Create project' }).click();

  await expect(page.getByRole('heading', { name: '3 steps to the first comment' })).toBeVisible();
  await expect(page.getByText('Not installed yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get the link' })).toBeDisabled();
  await page.getByLabel('Add staging host').fill('https://localhost/');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByTestId('hosts')).toContainText('localhost');
  await expect(page.getByText(/Waiting for the widget/)).toBeVisible();

  // The widget's own start is enough; nobody presses Check.
  const key = /data-project="([^"]+)"/.exec(await page.getByTestId('snippet').innerText())?.[1];
  const boot = await page.request.post(`${API}/v1/widget/boot`, { headers: { Origin: STAGING }, data: { projectKey: key } });
  expect(boot.status()).toBe(200);
  await expect(page.getByText(/^Installed, last seen/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('No comments yet')).toBeVisible();
  await expect(page.getByTestId('snippet')).toHaveCount(0);

  // The old address of the Sharing tab opens the same thing.
  await page.goto(`${page.url()}/links`);
  await expect(page.getByTestId('main-link')).toHaveValue(/[?&]review=/);

  // Archive and restore from Settings.
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByText('Archived, the widget is off')).toBeVisible();
  await page.getByRole('button', { name: 'Restore project' }).click();
  await expect(page.getByText(/^Installed, last seen/)).toBeVisible();
  await page.close();
});

test('a guest comments after entering only a name; the pin survives reload and 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(reviewUrl);

  const toolbar = page.getByRole('toolbar', { name: 'Pindrop' });
  await expect(toolbar).toBeVisible();
  // The review token is removed from the address bar.
  expect(new URL(page.url()).searchParams.has('review')).toBe(false);

  // A guest who has just arrived can comment at once, with one hint on how.
  const hint = page.getByText('Click anything to leave a comment');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await expect(hint).toBeVisible();

  await pickMode(page);
  const target = page.locator('#get-started');
  const { box } = await center(target);
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await expect(page.locator('#clicks')).toHaveText('0'); // the site's own click is prevented

  await page.getByLabel('Your name').fill('Dana');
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

  // The pin sits on the corner: the middle of the button, with its label, stays free.
  const pinBox = (await center(pin)).box;
  const button = await center(target);
  expect(pinBox.x).toBeGreaterThan(button.x);
  expect(pinBox.y).toBeLessThan(button.box.y);

  // C turns Comment mode off and on.
  await page.keyboard.press('c');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('c');
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');

  await page.setViewportSize({ width: 390, height: 844 });
  await target.scrollIntoViewIfNeeded();
  await expectPinOn(page, pin, target);

  // The name is remembered: the next comment asks for no name.
  await page.setViewportSize({ width: 1280, height: 800 });
  await pickMode(page);
  const demo = await center(page.getByRole('button', { name: 'Book a demo' }));
  await page.mouse.click(demo.x, demo.y);
  await expect(page.getByLabel('Your name')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await showPanel(page);
  await expect(page.getByRole('complementary', { name: 'Comments' })).toContainText('Dana');
});

test('links and sessions from before the rename keep working', async ({ browser }) => {
  const guest = await browser.newContext();
  const page = await guest.newPage();
  await page.goto(await createReviewLink(member, '/plain/'));
  await expect(modeSwitch(page)).toBeVisible();
  await page.evaluate((key) => {
    localStorage.setItem(`stagepin:session:${key}`, localStorage.getItem(`pindrop:session:${key}`) ?? '');
    localStorage.removeItem(`pindrop:session:${key}`);
  }, PROJECT_KEY);
  await page.goto(`/plain/?old=1#stagepin-${danaPin}`);
  await expect(page.getByRole('dialog', { name: `Comment ${danaPin} thread` })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('stagepin')))).toEqual([]);
  await guest.close();

  const signedOut = await browser.newContext();
  const prompt = await signedOut.newPage();
  await prompt.goto('/plain/?stagepin=signin');
  await expect(prompt.getByRole('button', { name: 'Sign in to Pindrop' })).toBeVisible();
  await signedOut.close();
});

test('without a session the widget renders nothing', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const apiCalls: string[] = [];
  page.on('request', (req) => {
    if (req.url().startsWith(API) && req.method() !== 'OPTIONS') apiCalls.push(new URL(req.url()).pathname);
  });
  await page.goto('/plain/');
  await page.waitForLoadState('networkidle');
  await expect(widgetRoot(page)).toHaveCount(0);
  expect(apiCalls).toEqual(['/v1/widget/boot']);
  expect(await page.evaluate(() => typeof window.__pindrop?.signIn)).toBe('function');
  await context.close();
});

test('a member signs in to the widget through the dashboard popup', async () => {
  const page = await member.newPage();
  await page.goto('/plain/?pindrop=signin');
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Sign in to Pindrop' }).click();
  const popup = await popupPromise;
  expect(popup.url()).toContain(`${DASHBOARD}/widget-auth`);
  await popup.waitForEvent('close');

  await commentMode(page);
  await expectPinOn(page, page.locator(`[data-pin-number="${danaPin}"]`), page.locator('#get-started'));
  await page.close();
});

test('a reset link returns link_revoked and the guest loses the widget', async ({ browser }) => {
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(reviewUrl);
  await expect(guestPage.getByRole('toolbar', { name: 'Pindrop' })).toBeVisible();

  const page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText(/Dana \(\d+\)/)).toBeVisible();
  await page.getByRole('button', { name: 'Reset link' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset link' }).click();
  await expect(page.getByTestId('main-link')).not.toHaveValue(new RegExp(`review=${new URL(reviewUrl).searchParams.get('review')}`));
  await expect(page.getByText(/Dana \(\d+\)/)).toBeVisible();
  await page.close();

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
  const url = `http://prod.localhost:5174/plain/?review=${reviewToken}&pindrop=signin`;
  await page.goto(url);
  await page.waitForLoadState('networkidle');

  await expect(widgetRoot(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign in to Pindrop' })).toHaveCount(0);
  // The only thing sent is the boot check, and the API never opens CORS for this host,
  // so the browser blocks it and the script stops there.
  expect([...apiPaths]).toEqual(['/v1/widget/boot']);
  expect(allowedOrigins.filter(Boolean)).toEqual([]);
  // Nothing was touched: the URL is as it was and no session was stored.
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pindrop')))).toEqual([]);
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
