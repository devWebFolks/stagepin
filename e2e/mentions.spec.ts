import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext } from '@playwright/test';
import { API, center, commentMode, createReviewLink, DASHBOARD, DEV_EMAIL, openThread, pickMode, signInDashboard, widgetSignIn, joinAsGuest } from './helpers';

// The tools of the comment and reply field: emoji, @ for people of the project, images.

test.describe.configure({ mode: 'serial' });

const MAIL_LOG = fileURLToPath(new URL('../apps/api/.test/mail-8787.log', import.meta.url));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let member: BrowserContext;
let client: BrowserContext;
let number: number;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  const url = await createReviewLink(member, '/plain/');
  client = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true });
  const page = await client.newPage();
  await page.goto(url);
  await joinAsGuest(page, 'Mia Client', 'mia@client.example');
  await page.close();
});

test.afterAll(async () => {
  await member.close();
  await client.close();
});

test('the tools appear with the first character; emoji and a person go into the text', async () => {
  const page = await member.newPage();
  await widgetSignIn(page);
  await pickMode(page);
  const { x, y } = await center(page.locator('h1'));
  await page.mouse.click(x, y);
  const form = page.getByRole('form', { name: 'New comment' });
  const field = form.getByRole('textbox', { name: 'Comment' });
  // The tools are there before anything is typed.
  await expect(form.getByRole('button', { name: 'Mention someone' })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Attach files' })).toBeEnabled();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/composer-empty.png` });
  await form.getByRole('button', { name: 'Emoji' }).click();
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('👍');
  await field.fill('');

  await page.keyboard.type('Nice ');
  await form.getByRole('button', { name: 'Emoji' }).click();
  const picker = form.getByRole('dialog', { name: 'Emoji' });
  // Esc closes the picker only; arrows and Enter choose.
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(field).toBeFocused();
  await form.getByRole('button', { name: 'Emoji' }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('Nice 👍');
  await expect(field).toBeFocused();

  await page.keyboard.type(' @mi');
  const people = form.getByRole('listbox', { name: 'People' });
  await expect(people.getByRole('option', { name: /Mia Client/ })).toContainText('Guest');
  await page.keyboard.press('Enter');
  await expect(people).toHaveCount(0);
  await expect(field).toHaveValue('Nice 👍 @Mia Client ');
  await page.keyboard.type('please check');

  const created = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments`) && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Post' }).click();
  const { comment } = await (await created).json();
  number = comment.number;
  expect(comment.mentions).toEqual([{ name: 'Mia Client', isYou: false }]);
  await expect(form).toHaveCount(0);
  await expect.poll(() => readFileSync(MAIL_LOG, 'utf8')).toContain('notice to=mia@client.example subject=');
  await page.close();
});

test('the client sees the mention and replies with an image and a mention from a phone', async () => {
  const page = await client.newPage();
  await page.goto('/plain/');
  await commentMode(page);
  const thread = await openThread(page, number);
  await expect(thread.locator('.mention.you')).toHaveText('@Mia Client');

  const field = thread.getByRole('textbox', { name: `Reply to comment ${number}` });
  await field.fill('Done, see');
  await thread.getByRole('button', { name: 'Mention someone' }).tap();
  // The client is not offered themself, and nobody's email is shown.
  const people = thread.getByRole('listbox', { name: 'People' });
  await expect(people.getByRole('option').first()).toContainText('Team');
  await expect(people).not.toContainText('Mia Client');
  await expect(people).not.toContainText('.local');
  const box = (await people.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await people.getByRole('option').first().tap();
  await thread.getByLabel('Choose files').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(thread.getByRole('img', { name: 'Image 1 to attach' })).toBeVisible();
  await thread.getByRole('button', { name: 'Reply', exact: true }).tap();
  const reply = thread.locator('.reply');
  await expect(reply.locator('.mention')).toHaveCount(1);
  await expect(reply.getByRole('img', { name: 'Image 1 attached to the comment' })).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(thread.getByRole('list', { name: 'Images to attach' })).toHaveCount(0);
  await page.close();
});

test('the dashboard shows the image of a reply and the mention', async () => {
  const page = await member.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  await page.getByRole('row', { name: `Open comment ${number}` }).click();
  const sheet = page.getByRole('dialog', { name: `Comment #${number}` });
  await expect(sheet.getByText('@Mia Client', { exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Open image 1' })).toBeVisible();
  await page.close();
});
