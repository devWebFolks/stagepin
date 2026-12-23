import { expect, test } from '@playwright/test';
import { API, DASHBOARD, DEV_EMAIL, PROJECT_KEY, signInDashboard, STAGING } from './helpers';

// What opening a site from the list costs in API calls.

test('opening a site from the list asks only for its comments', async ({ browser }) => {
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
  const lists = [...new Set(asked.filter((a) => a.startsWith('GET /v1/')))];
  expect(lists).toHaveLength(1);
  expect(lists[0]).toMatch(/\/comments$/);

  // Back to the list at once: it is still fresh.
  asked.length = 0;
  await page.goBack();
  await expect(site).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(asked.filter((a) => a.startsWith('GET /v1/'))).toEqual([]);
  await member.close();
});
