import { expect, test } from '@playwright/test';
import { DASHBOARD, DEV_EMAIL, loginCodeFor, PROJECT_KEY, signInDashboard, STAGING, withoutHand } from './helpers';

// One page for signing in and up: an email, then the six-digit code from the email.
test('a new account signs in with the emailed code', async ({ page }) => {
  await page.goto(`${DASHBOARD}/sign-up`);
  await expect(page.getByRole('heading', { name: 'Start using Stagepin' })).toBeVisible();
  // The local API has a (fake) Google client and the test password configured.
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'sign in with a password instead.' })).toBeVisible();
  expect(await withoutHand(page)).toEqual([]);

  const email = `new-${Date.now()}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText(/Send again in \d+s/)).toBeVisible();

  // A wrong code says so and clears the boxes.
  const code = await loginCodeFor(email);
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  await page.getByLabel('Sign-in code').fill(wrong);
  await expect(page.getByText('That code is wrong or has expired')).toBeVisible();

  // The right one signs in as soon as the sixth digit is typed.
  await page.getByLabel('Sign-in code').fill(code);
  await expect(page.getByRole('button', { name: `Account, ${email}` })).toBeVisible();

  // Signed in, the sign-in page sends you to your sites.
  await page.goto(`${DASHBOARD}/sign-in`);
  await expect(page.getByRole('heading', { name: 'Sites', exact: true })).toBeVisible();
});

test('a mistyped email can be changed from the code step', async ({ page }) => {
  await page.goto(`${DASHBOARD}/sign-in`);
  await page.getByLabel('Email').fill('first-typo@example.com');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Use a different email' }).click();
  await expect(page.getByLabel('Email')).toHaveValue('first-typo@example.com');
});

test('terms and privacy open from the sign-in page and need no account', async ({ page }) => {
  await page.goto(`${DASHBOARD}/sign-in`);
  await page.getByRole('link', { name: 'Terms of service' }).click();
  await expect(page.getByRole('heading', { name: 'Terms of service', level: 1 })).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy policy', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Stagepin' }).click();
  await expect(page.getByRole('heading', { name: 'Start using Stagepin' })).toBeVisible();
});

test('an unknown address shows Page not found inside the app', async ({ browser }) => {
  const context = await browser.newContext();
  await signInDashboard(context, DEV_EMAIL);
  const page = await context.newPage();
  await page.goto(`${DASHBOARD}/no-such-page`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to sites' }).click();
  await expect(page.getByRole('heading', { name: 'Sites', exact: true })).toBeVisible();
  await context.close();
});

test('the widget popup tells an account without access what to do, and can switch accounts', async ({ browser }) => {
  const context = await browser.newContext();
  await signInDashboard(context, 'outsider@example.com');
  const page = await context.newPage();
  await page.goto(`${DASHBOARD}/sign-in`);
  const url = `${DASHBOARD}/widget-auth?project=${PROJECT_KEY}&origin=${encodeURIComponent(STAGING)}`;
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate((u) => window.open(u, 'auth'), url)]);
  await expect(popup.getByRole('heading', { name: 'No access to this site' })).toBeVisible();
  await expect(popup.getByText('outsider@example.com')).toBeVisible();
  await expect(popup).toHaveTitle('Stagepin');
  await popup.getByRole('button', { name: 'Use another account' }).click();
  await expect(popup.getByRole('heading', { name: 'Start using Stagepin' })).toBeVisible();
  await context.close();
});
