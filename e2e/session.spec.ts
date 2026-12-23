import { expect, test } from '@playwright/test';
import { API, DASHBOARD, dashboardSession, DEV_EMAIL, magicLinkFor, openMagicLink, signInDashboard } from './helpers';

// Signing in by the emailed link, and what happens when the session or the connection is lost.

const SESSION_KEY = 'stagepin:dashboard-session';
const askForLink = async (page: import('@playwright/test').Page, email: string, ip: string) => {
  const res = await page.request.post(`${API}/v1/auth/magic-link`, { headers: { Origin: DASHBOARD, 'CF-Connecting-IP': ip }, data: { email } });
  expect(res.status()).toBe(200);
};

test('a mail scanner that opens the link does not use it up', async ({ browser, page }) => {
  const email = 'scanned@dev.example';
  await askForLink(page, email, '203.0.113.81');
  const scanner = await browser.newContext();
  const scan = await scanner.newPage();
  await scan.goto(await magicLinkFor(email));
  await expect(scan.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
  await scanner.close();

  await openMagicLink(page, email);
  await expect(page.getByRole('heading', { name: 'Sites', exact: true })).toBeVisible();
  // Used now: the second time it says so.
  await page.evaluate((key) => localStorage.removeItem(key), SESSION_KEY);
  await openMagicLink(page, email);
  await expect(page.getByText('That sign-in link was already used or has expired.')).toBeVisible();
});

test('the token does not stay in the address bar', async ({ page }) => {
  await page.goto(`${DASHBOARD}/auth/confirm#token=secret&next=%2Fbilling`);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page).toHaveURL(`${DASHBOARD}/auth/confirm`);
});

test('without a connection people stay signed in and can try again', async ({ context, page }) => {
  await signInDashboard(context, DEV_EMAIL);
  const session = await dashboardSession(context);
  await page.route(`${API}/v1/auth/me*`, (route) => route.abort());
  await page.goto(`${DASHBOARD}/billing`);
  await expect(page.getByRole('heading', { name: 'Stagepin did not open' })).toBeVisible();
  await page.unroute(`${API}/v1/auth/me*`);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Billing', exact: true })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBe(session);
});

test('a session that ends while the page is open leads to sign-in, and back to the same page', async ({ context, page }) => {
  await signInDashboard(context, DEV_EMAIL);
  const session = await dashboardSession(context);
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('link', { name: 'Installation' }).click();
  await expect(page.getByTestId('hosts')).toBeVisible();
  const here = page.url();

  // In one step: this page checks the installation in the background, and that request could be
  // the first to find the session ended.
  await page.getByRole('link', { name: 'Notifications', exact: true }).evaluate((link: HTMLElement, key) => {
    localStorage.setItem(key, 'expired');
    link.click();
  }, SESSION_KEY);
  await expect(page.getByText('Your session has ended.')).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY)).toBeNull();

  // Answered here, so that the test does not run into the limit of emails.
  await page.route(`${API}/v1/auth/magic-link*`, (route) => route.fulfill({ json: { ok: true }, headers: { 'Access-Control-Allow-Origin': DASHBOARD } }));
  await page.route(`${API}/v1/auth/code*`, (route) => route.fulfill({ json: { session }, headers: { 'Access-Control-Allow-Origin': DASHBOARD } }));
  await page.getByLabel('Email').fill(DEV_EMAIL);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page).toHaveURL(here.replace('/install', '/notifications'));
  await expect(page.getByRole('heading', { name: 'New comments', exact: true })).toBeVisible();
});
