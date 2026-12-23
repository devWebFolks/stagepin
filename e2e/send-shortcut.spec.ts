import { expect, test, type Page } from '@playwright/test';
import { center, createReviewLink, DEV_EMAIL, openThread, pickMode, signInDashboard, widgetSignIn } from './helpers';

// Cmd+Enter on a Mac and Ctrl+Enter on Windows send whatever is being written.

/** A comment of the first test, for a link straight to it. */
let number = 0;

const field = (page: Page) => page.getByRole('textbox', { name: 'Comment', exact: true });

/** Each comment to the left of the last one: a click on a pin that is already there opens its thread. */
let shift = 40;
async function compose(page: Page, body: string) {
  await pickMode(page);
  const { x, y } = await center(page.getByRole('button', { name: 'Get started' }));
  await page.mouse.click(x + shift, y);
  shift -= 40;
  await field(page).fill(body);
}

const posted = (page: Page) =>
  page
    .waitForResponse((r) => /\/v1\/comments$/.test(r.url()) && r.request().method() === 'POST')
    .then(async (r) => (await r.json()).comment as { number: number; body: string });

test('a new comment, an edit and a reply go out with Cmd or Ctrl and Enter', async ({ browser }) => {
  const member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  const page = await member.newPage();
  await widgetSignIn(page, '/plain/');

  for (const keys of ['Meta+Enter', 'Control+Enter']) {
    await compose(page, 'First line');
    await expect(page.getByRole('button', { name: 'Post' })).toHaveAttribute('title', /Post \((⌘ |Ctrl\+)Enter\)/);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter'); // on its own it starts a new line
    await page.keyboard.type(keys);
    const comment = posted(page);
    await page.keyboard.press(keys);
    expect((await comment).body).toBe(`First line\n${keys}`);
    await expect(field(page)).toHaveCount(0);
    number = (await comment).number;
  }

  // An open list of people does not take the shortcut for a choice.
  await compose(page, '');
  await page.keyboard.type('Ask @');
  await expect(page.getByRole('listbox')).toBeVisible();
  const asked = posted(page);
  await page.keyboard.press('ControlOrMeta+Enter');
  expect((await asked).body).toBe('Ask @');

  const thread = await openThread(page, number);
  await thread.getByRole('textbox', { name: 'Reply' }).fill('A reply');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(thread.getByRole('listitem').filter({ hasText: 'A reply' })).toHaveCount(1);

  await thread.getByRole('button', { name: 'More actions' }).first().click();
  await thread.getByRole('button', { name: 'Edit', exact: true }).first().click();
  await thread.getByRole('textbox', { name: 'Edit comment' }).fill('Edited from the keyboard');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(thread.getByRole('textbox', { name: 'Edit comment' })).toHaveCount(0);
  await expect(thread).toContainText('Edited from the keyboard');
  await member.close();
});

test('a guest can send from the email field, once everything is filled in', async ({ browser }) => {
  const member = await browser.newContext();
  await signInDashboard(member, DEV_EMAIL);
  const link = await createReviewLink(member);
  await member.close();
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await guest.newPage();
  // A link to one comment opens it without asking who this is, so the form asks.
  await page.goto(`${link}#stagepin-${number}`);
  await expect(page.getByRole('dialog', { name: `Comment ${number} thread` })).toBeVisible();
  await page.keyboard.press('Escape');
  const { x, y } = await center(page.locator('h1'));
  await page.mouse.click(x, y);
  await field(page).fill('From a guest');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(field(page)).toHaveValue('From a guest'); // no name yet: nothing is sent or lost
  await page.getByRole('textbox', { name: 'Your name' }).fill('Shortcut Guest');
  await page.getByRole('textbox', { name: 'Email' }).fill('shortcut@example.com');
  const comment = posted(page);
  await page.keyboard.press('ControlOrMeta+Enter');
  expect((await comment).body).toBe('From a guest');
  await guest.close();
});
