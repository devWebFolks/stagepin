import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, center, commentOn, createReviewLink, DEV_EMAIL, joinAsGuest, loginCodeFor, modeSwitch, openThread, pasteScreenshot, pickMode, showPanel, signInDashboard, STAGING, widgetSignIn } from './helpers';

// What people write in the widget is kept, an email in use needs its code, and comments show
// on the page they were left on.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, '/plain/');
});
test.afterAll(() => member.close());

const field = () => page.getByRole('textbox', { name: 'Comment' });
const write = async (name: string) => {
  await pickMode(page);
  const { x, y } = await center(page.getByRole('button', { name }));
  await page.mouse.click(x, y);
};

test('text not sent yet comes back after Esc and a reload, and goes with Cancel', async () => {
  await write('Get started');
  await field().fill('Half a thought');
  await page.keyboard.press('Escape');
  await expect(field()).toHaveCount(0);
  await write('Book a demo');
  await expect(field()).toHaveValue('Half a thought');
  await page.reload();
  await write('Book a demo');
  await expect(field()).toHaveValue('Half a thought');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await write('Book a demo');
  await expect(field()).toHaveValue('');
  await page.keyboard.press('Escape');

  await commentOn(page, page.getByRole('button', { name: 'Get started' }), 'Sent for real');
  await write('Book a demo');
  await expect(field()).toHaveValue('');
  await page.keyboard.press('Escape');
});

test('an image can go without a text', async () => {
  await write('Get started');
  await expect(page.getByRole('button', { name: 'Post' })).toBeDisabled();
  await pasteScreenshot(page);
  await expect(page.getByRole('img', { name: 'Image 1 to attach' })).toBeVisible();
  const created = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments`) && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post' }).click();
  expect((await (await created).json()).comment).toMatchObject({ body: 'See the image', imageCount: 1 });
});

test('in a single-page app the text waits on its own page', async () => {
  await page.goto('/spa/');
  await write('Start here');
  await field().fill('About the home page');
  await page.evaluate(() => (document.querySelector('a[href="/spa/about"]') as HTMLElement).click());
  await write('Meet the team');
  await expect(field()).toHaveValue('');
  await page.keyboard.press('Escape');
  await page.goBack();
  await write('Start here');
  await expect(field()).toHaveValue('About the home page');
  await page.keyboard.press('Escape');
});

test('an address with and without the last slash is one page', async () => {
  await page.goto('/plain/');
  const number = await commentOn(page, page.getByRole('button', { name: 'Get started' }), 'Same page');
  await page.goto('/plain');
  await expect(page.locator(`[data-pin-number="${number}"]`)).toBeVisible();
});

test('a comment on one product does not show on another', async () => {
  // One path, and the query says which product it is.
  const product = async (n: number) => {
    await page.goto(`/plain/?product=${n}&utm_source=mail`);
    await page.evaluate((text) => (document.querySelector('h1')!.textContent = text), `Product number ${n}, one of a kind: ${'abc'[n]!.repeat(20)}`);
  };
  await product(1);
  const number = await commentOn(page, page.locator('h1'), 'Wrong price');
  const pin = page.locator(`[data-pin-number="${number}"]`);
  await expect(pin).toBeVisible();
  await product(2);
  await showPanel(page);
  await expect(page.getByRole('article', { name: `Comment ${number}` })).toBeVisible();
  await expect(pin).toHaveCount(0);
  // Its card leads to the product it is about.
  await page.getByRole('button', { name: `Show comment ${number} on the page` }).click();
  await expect(page).toHaveURL(/product=1/);
});

test('a stored address that is not a web page is never opened', async () => {
  await page.goto('/plain/');
  const number = await commentOn(page, page.getByRole('button', { name: 'Book a demo' }), 'Harmless');
  // As if an old row had such an address: on another page, so that its card has to navigate.
  await page.route(`${API}/v1/comments*`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const data = await res.json();
    for (const c of data.comments) if (c.number === number) Object.assign(c, { pagePath: '/elsewhere', pageUrl: 'javascript:window.__ran=1//' });
    return route.fulfill({ response: res, json: data });
  });
  await page.reload();
  await showPanel(page);
  await page.getByRole('button', { name: `Show comment ${number} on the page` }).click();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
  await expect(page).toHaveURL(`${STAGING}/plain/`);
  await page.unroute(`${API}/v1/comments*`);
});

test('a link that could not be copied is shown', async () => {
  await page.goto('/plain/');
  const number = await commentOn(page, page.getByRole('button', { name: 'Get started' }), 'Copy my link');
  const thread = await openThread(page, number);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('no access'));
  });
  await thread.getByRole('button', { name: /more|actions/i }).first().click();
  await page.getByText('Copy link').click();
  await expect(thread.getByText('Could not copy. Here is the link:')).toBeVisible();
});

test('an email already in use needs the code sent to it', async ({ browser }) => {
  const link = await createReviewLink(member, '/plain/');
  const email = 'nora@client.example';
  const first = await browser.newContext();
  const a = await first.newPage();
  await a.goto(link);
  await joinAsGuest(a, 'Nora', email);
  await commentOn(a, a.getByRole('button', { name: 'Get started' }), 'Mine');

  const second = await browser.newContext();
  const b = await second.newPage();
  await b.goto(link);
  await modeSwitch(b).click();
  const join = b.getByRole('dialog', { name: 'Continue as guest' });
  await join.getByLabel('Your name').fill('Not Nora');
  await join.getByLabel('Email').fill(email);
  await join.getByRole('button', { name: 'Continue' }).click();
  const check = b.getByRole('dialog', { name: 'Check your email' });
  await expect(check).toContainText(email);
  if (process.env.SHOTS) await b.screenshot({ path: `${process.env.SHOTS}/guest-code.png` });
  const code = await loginCodeFor(email);
  await check.getByLabel('Code').fill(code === '000000' ? '111111' : '000000');
  await check.getByRole('button', { name: 'Continue' }).click();
  await expect(check.getByText(/wrong or has expired/)).toBeVisible();
  // Another email is the way out for someone whose email this is not.
  await check.getByRole('button', { name: 'Use another email' }).click();
  await expect(join.getByLabel('Email')).toHaveValue(email);
  await join.getByRole('button', { name: 'Continue' }).click();
  await check.getByRole('button', { name: 'Send a new code' }).click();
  await expect(check.getByText('We sent a new code.')).toBeVisible();
  await check.getByLabel('Code').fill(await loginCodeFor(email));
  await check.getByRole('button', { name: 'Continue' }).click();
  await expect(modeSwitch(b)).toHaveAttribute('aria-checked', 'true');
  await first.close();
  await second.close();
});
