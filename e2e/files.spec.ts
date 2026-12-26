import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { sampleFile, zip } from '../packages/shared/test/sample-files';
import { API, center, commentMode, DASHBOARD, DEV_EMAIL, openThread, pickMode, signInDashboard, widgetSignIn } from './helpers';

// The paperclip: files of many kinds go with a comment or a reply and open from the widget and the dashboard.

test.describe.configure({ mode: 'serial' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const file = (name: string, size = 2048) => ({ name, mimeType: '', buffer: Buffer.from(sampleFile(name, size)) });
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

let member: BrowserContext;
let page: Page;
let number: number;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page);
});

test.afterAll(() => member.close());

test('files go with a comment, up to five and 10 MB together', async () => {
  await pickMode(page);
  const { x, y } = await center(page.locator('h1'));
  await page.mouse.click(x, y);
  const form = page.getByRole('form', { name: 'New comment' });
  const clip = form.getByRole('button', { name: 'Attach files' });
  // The paperclip comes first.
  const boxes = await Promise.all(['Attach files', 'Emoji', 'Mention someone'].map((name) => form.getByRole('button', { name }).boundingBox()));
  expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x);
  expect(boxes[1]!.x).toBeLessThan(boxes[2]!.x);

  const input = form.getByLabel('Choose files');
  const list = form.getByRole('list', { name: 'Files to attach' }).getByRole('listitem');
  const MB = 1024 * 1024;
  await input.setInputFiles([file('video.mov', 6 * MB), file('archive.zip', 5 * MB), file('setup.exe')]);
  await expect(list).toHaveCount(1);
  await expect(form.getByRole('alert')).toContainText('Files can take up to 10 MB in total');
  await expect(form.getByRole('alert')).toContainText("setup.exe is a type of file that can't be added");
  await shot(page, 'files-error');
  await form.getByRole('button', { name: 'Remove video.mov' }).click();
  await expect(list).toHaveCount(0);
  await expect(form.getByRole('alert')).toHaveCount(0);

  // What is inside counts too, and is told before anything is sent.
  await input.setInputFiles([
    { name: 'brief.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ program') },
    { name: 'photos.zip', mimeType: 'application/zip', buffer: Buffer.from(zip({ 'photo.jpg.exe': 'x' })) },
  ]);
  await expect(form.getByRole('alert')).toContainText("brief.pdf is not a real PDF file. photos.zip has photo.jpg.exe inside, which can't be added");
  await expect(list).toHaveCount(0);
  await shot(page, 'files-unsafe');

  await input.setInputFiles([
    file('Brand guidelines and all the texts for the new website, final version.pdf', 2.4 * MB),
    { name: 'photo.png', mimeType: 'image/png', buffer: PNG },
    file('prices.xlsx', 46_000),
    file('logo.svg'),
    file('notes.md'),
    file('one-too-many.csv'),
  ]);
  await expect(list).toHaveCount(4);
  await expect(form.getByRole('alert')).toContainText('up to 5 files');
  await expect(clip).toBeDisabled();
  await form.getByRole('button', { name: 'Remove notes.md' }).click();
  await expect(clip).toBeEnabled();
  await shot(page, 'files-composer');

  const created = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments`) && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Post' }).click();
  const { comment } = await (await created).json();
  number = comment.number;
  expect(comment).toMatchObject({ body: 'See the files', imageCount: 1 });
  expect(comment.files.map((f: { name: string }) => f.name)).toEqual([expect.stringContaining('Brand'), 'prices.xlsx', 'logo.svg']);
  await expect(form).toHaveCount(0);
});

test('in the thread a file is saved under its name, and a PDF opens in a tab', async () => {
  const thread = await openThread(page, number);
  const saved = page.waitForEvent('download');
  await thread.getByRole('button', { name: 'Download prices.xlsx' }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe('prices.xlsx');
  expect((await readFile(await download.path())).equals(file('prices.xlsx', 46_000).buffer)).toBe(true);

  const opened = page.waitForEvent('popup');
  await thread.getByRole('button', { name: /^Open Brand/ }).click();
  await (await opened).close();
  await expect(thread.getByRole('alert')).toHaveCount(0);

  await thread.getByLabel('Choose files').setInputFiles(file('answer.docx'));
  await thread.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(thread.locator('.reply').getByRole('button', { name: 'Download answer.docx' })).toBeVisible();
  await expect(thread.locator('.reply')).toContainText('See the file');
  await shot(page, 'files-thread');
});

test('the dashboard lists the files and saves them', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Plain fixture' }).click();
  const row = page.getByRole('row', { name: `Open comment ${number}` });
  await expect(row).toContainText('3 files');
  await row.click();
  const sheet = page.getByRole('dialog', { name: `Comment #${number}` });
  await expect(sheet.getByRole('button', { name: 'Download answer.docx' })).toBeVisible();
  const saved = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Download logo.svg' }).click();
  expect((await saved).suggestedFilename()).toBe('logo.svg');
  await expect(sheet.getByRole('button', { name: 'Open image 1' })).toBeVisible();
  await shot(page, 'files-sheet');
});

test('on a phone a file fits the thread and has a large enough target', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await signInDashboard(phone, DEV_EMAIL);
  const small = await phone.newPage();
  await widgetSignIn(small);
  await commentMode(small);
  const thread = await openThread(small, number);
  await thread.getByLabel('Choose files').setInputFiles([file('A long name of a presentation for the client.pptx'), file('b.csv')]);
  for (const button of [thread.getByRole('button', { name: /^Open Brand/ }), thread.getByRole('button', { name: 'Remove b.csv' })]) {
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  }
  expect((await thread.getByRole('button', { name: /^Open Brand/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await shot(small, 'files-phone');
  await phone.close();
});
