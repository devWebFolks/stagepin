import { expect, test } from '@playwright/test';
import { API, DASHBOARD, dashboardSession, DEV_EMAIL, PROJECT_KEY, signInDashboard, STAGING, widgetRoot, widgetSignIn } from './helpers';

// What an open page costs in API calls, in the dashboard and on a site.

test('opening a site from the list asks only for its comments and its team', async ({ browser }) => {
  const member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  const page = await member.newPage();
  // A site where the widget runs; without it the page also asks whether it has started.
  await page.request.post(`${API}/v1/widget/boot`, { headers: { Origin: STAGING }, data: { projectKey: PROJECT_KEY } });
  const asked: string[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/(v1|storage)\//.test(path) && r.method() !== 'OPTIONS') asked.push(`${r.method()} ${path.replace(/[\w-]{30,}/g, ':id')}`);
  });
  await page.goto(`${DASHBOARD}/projects`);
  const site = page.getByRole('link', { name: 'Plain fixture' });
  await expect(site).toBeVisible();
  await page.waitForLoadState('networkidle');
  asked.length = 0;

  await site.click();
  await expect(page.getByRole('group', { name: 'Status' }).or(page.getByText('No comments yet'))).toBeVisible();
  await page.waitForLoadState('networkidle');
  // The development build runs effects twice, hence the set.
  const lists = [...new Set(asked.filter((a) => a.startsWith('GET /v1/')))].sort();
  expect(lists).toHaveLength(2);
  expect(lists[0]).toMatch(/\/comments$/);
  // The faces that open Share.
  expect(lists[1]).toMatch(/\/team$/);

  // Back to the list at once: it is still fresh.
  asked.length = 0;
  await page.goBack();
  await expect(site).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(asked.filter((a) => a.startsWith('GET /v1/'))).toEqual([]);
  await member.close();
});

test('on an archived site the widget asks once and then keeps quiet, until the site is back', async ({ browser }) => {
  const member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  const page = await member.newPage();
  await widgetSignIn(page, '/plain/');
  const headers = { Origin: DASHBOARD, Authorization: `Bearer ${await dashboardSession(member)}` };
  const { projects } = await (await page.request.get(`${API}/v1/projects`, { headers })).json();
  const { id } = projects.find((p: { publicKey: string }) => p.publicKey === PROJECT_KEY);
  const archive = (archived: boolean) => page.request.patch(`${API}/v1/projects/${id}`, { headers, data: { archived } });
  let asked = 0;
  page.on('request', (r) => {
    if (r.url().startsWith(API)) asked++;
  });
  const visit = async (path: string) => {
    asked = 0;
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  };

  await archive(true);
  try {
    await visit('/plain/');
    expect(asked).toBeGreaterThan(0);
    await expect(widgetRoot(page)).toHaveCount(0);
    await visit('/plain/pricing.html');
    expect(asked).toBe(0);
  } finally {
    await archive(false);
  }
  // A link of ours asks again, and from then on the widget is there as before.
  await visit('/plain/?stagepin=signin');
  await expect(widgetRoot(page)).toHaveCount(1);
  await visit('/plain/');
  await expect(widgetRoot(page)).toHaveCount(1);
  await member.close();
});
