import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, DASHBOARD, dashboardSession, DEV_EMAIL, signInDashboard, STAGING, widgetSignIn } from './helpers';

// Site addresses people type, copying without the clipboard, and long lists of comments.

let member: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
});
test.afterAll(() => member.close());

test('a wrong address is explained next to its field, and nothing is sent', async () => {
  let sent = 0;
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/v1/projects') && sent++);
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('button', { name: 'New site' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add a site' });
  await dialog.getByLabel('Site name').fill('Address test');
  for (const wrong of ['acme', 'me@acme.com', '*.acme.com', 'javascript:alert(1)']) {
    await dialog.getByLabel('URL address').fill(wrong);
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.locator('#site-host-error')).toBeVisible();
    await expect(dialog.getByLabel('URL address')).toHaveAttribute('aria-invalid', 'true');
  }
  expect(sent).toBe(0);
  await page.keyboard.press('Escape');
});

test('http and the port are kept, and the site opens there', async () => {
  test.setTimeout(60_000); // an open page asks every 30 seconds whether the widget runs
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('button', { name: 'New site' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add a site' });
  await dialog.getByLabel('Site name').fill('Ported');
  await dialog.getByLabel('URL address').fill('http://127.0.0.1:5174/plain');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('dialog', { name: 'Paste the code' }).getByRole('button', { name: /later/ }).click();
  // The name becomes a link with the widget's first start there.
  const key = /data-project="([^"]+)"/.exec(await page.getByTestId('snippet').innerText())?.[1];
  await page.request.post(`${API}/v1/widget/boot`, { headers: { Origin: 'http://127.0.0.1:5174' }, data: { projectKey: key } });
  const open = await page.getByRole('main').getByRole('link', { name: 'Ported' }).getAttribute('href', { timeout: 35_000 });
  const answer = await page.request.post(`${API}/v1/open-link`, {
    headers: { Origin: DASHBOARD },
    data: { reviewToken: new URL(open!).searchParams.get('review') },
  });
  expect((await answer.json()).url).toContain('http://127.0.0.1:5174/plain/');
});

test('when copying fails it says so and gives the text', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('link', { name: 'Installation' }).click();
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('no access'));
  });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByText('Could not copy. Copy it by hand:')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copied' })).toHaveCount(0);
});

test('a long list is drawn in parts as it is scrolled, and counts all of it', async () => {
  const headers = { Origin: DASHBOARD, Authorization: `Bearer ${await dashboardSession(member)}` };
  const { projects } = await (await member.request.get(`${API}/v1/projects`, { headers })).json();
  const { id } = projects.find((p: { name: string }) => p.name === 'Plain fixture');
  const row = {
    kind: 'comment', body: 'Long list', pagePath: '/plain', pageUrl: 'http://localhost:5174/plain/', status: 'open', inReview: null,
    resolvedBy: null, resolvedAt: null, authorName: 'Dana', authorEmail: null, authorAvatar: null, createdAt: '2026-12-01T10:00:00.000Z',
    replies: 0, hasScreenshot: false, imageCount: 0, images: [], browser: null, os: null, device: null, viewport: null,
  };
  const comments = Array.from({ length: 450 }, (_, i) => ({ ...row, id: `long-${i}`, number: 450 - i }));
  await page.route(`${API}/v1/projects/${id}/comments*`, (route) =>
    route.fulfill({ json: { comments }, headers: { 'Access-Control-Allow-Origin': DASHBOARD } }),
  );
  // The comments show once the widget has run on the site.
  const site = await member.newPage();
  await widgetSignIn(site, `${STAGING}/plain/`);
  await site.close();
  await page.goto(`${DASHBOARD}/projects/${id}?view=list`);
  const rows = page.getByRole('row', { name: /Open comment/ });
  await expect(rows.first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open\s*450$/ })).toBeVisible();
  expect(await rows.count()).toBeLessThan(250);
  await expect(async () => {
    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, 20_000);
    expect(await rows.count()).toBe(450);
  }).toPass();
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Board' }).click();
  await expect(page.getByRole('article').first()).toBeVisible();
  expect(await page.getByRole('article').count()).toBeLessThan(451);
});
