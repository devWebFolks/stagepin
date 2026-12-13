import { expect, test } from '@playwright/test';
import { DASHBOARD, magicLinkFor } from './helpers';

// Sign-up page: reachable from sign-in, sends a magic link, and the link signs the user in.
test('sign-up page creates an account through the email link', async ({ page }) => {
  await page.goto(`${DASHBOARD}/sign-in`);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your Stagepin account' })).toBeVisible();
  // The local API has a (fake) Google client configured, so the button shows.
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();

  const email = `new-${Date.now()}@example.com`;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Sign up with email' }).click();
  await expect(page.getByText('finish creating your account')).toBeVisible();

  await page.goto(await magicLinkFor(email));
  await expect(page.getByRole('button', { name: `Account, ${email}` })).toBeVisible();

  // Signed in, the sign-up page sends you to your projects.
  await page.goto(`${DASHBOARD}/sign-up`);
  await expect(page.getByRole('heading', { name: 'Create your Stagepin account' })).toHaveCount(0);
});
