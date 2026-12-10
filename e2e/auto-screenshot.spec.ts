import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, center, DEV_EMAIL, signInDashboard, widgetSignIn, openThread } from './helpers';

// The composer's "automatic screenshot" checkbox: on by default; when on, Post renders
// the visible viewport (without the widget) and attaches it to the comment.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let page: Page;

const PAGE = '/webflow-cms/';
const autoBox = (p: Page) => p.getByRole('checkbox', { name: /screenshot of this screen automatically/ });

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, PAGE);
});

test.afterAll(async () => {
  await member.close();
});

async function openComposerOn(selector: string) {
  const toolbar = page.getByRole('toolbar', { name: 'Stagepin' });
  await toolbar.getByRole('button', { name: 'Comment', exact: true }).click();
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded();
  const { x, y } = await center(target);
  await page.mouse.click(x, y);
}

async function post(body: string) {
  await page.getByRole('textbox', { name: 'Comment' }).fill(body);
  const created = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments`) && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post' }).click();
  const json = await (await created).json();
  await page.getByRole('toolbar', { name: 'Stagepin' }).getByRole('button', { name: 'Browse', exact: true }).click();
  return json.comment as { number: number; hasScreenshot: boolean };
}

test('the checkbox is on by default; turned off, nothing is attached', async () => {
  await openComposerOn('a[href="/work/case-2"]');
  await expect(autoBox(page)).toBeChecked();
  await autoBox(page).uncheck();
  const comment = await post('No screenshot here');
  expect(comment.hasScreenshot).toBe(false);
});

test('with the checkbox on, Post attaches a viewport screenshot', async () => {
  await page.mouse.wheel(0, 400);
  await openComposerOn('a[href="/work/case-4"]');
  // The reviewer's "off" from the previous comment is remembered.
  await expect(autoBox(page)).not.toBeChecked();
  await autoBox(page).check();
  const uploaded = page.waitForRequest((r) => r.url().startsWith(`${API}/v1/uploads`) && r.method() === 'POST');
  // The screenshot is attached right after the comment is created, so that the
  // comment's own numbered pin can be drawn on it.
  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  const created = await post('Screenshot taken for me');
  expect(created.hasScreenshot).toBe(false);
  // Screenshots are re-encoded as WebP before upload to keep storage small.
  expect((await uploaded).headers()['content-type']).toBe('image/webp');
  const comment = (await (await attached).json()).comment as { number: number; hasScreenshot: boolean };
  expect(comment.hasScreenshot).toBe(true);

  const thread = await openThread(page, comment.number);
  const img = thread.getByRole('img', { name: 'Screenshot attached to the comment' });
  await expect(img).toBeVisible();
  const size = await img.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    return { w: el.naturalWidth, h: el.naturalHeight };
  });
  if (process.env.SAVE_SHOT) {
    const b64 = await img.evaluate(async (el: HTMLImageElement) => {
      const buf = new Uint8Array(await (await fetch(el.src)).arrayBuffer());
      let out = '';
      for (const c of buf) out += String.fromCharCode(c);
      return btoa(out);
    });
    writeFileSync(process.env.SAVE_SHOT, Buffer.from(b64, 'base64'));
  }
  // Viewport aspect ratio (1280 × 800, scrollbar aside), not the full page height.
  expect(size.w / size.h).toBeGreaterThan(1.4);
  expect(size.w / size.h).toBeLessThan(1.7);
  await thread.getByRole('button', { name: 'Close comment' }).click();
  await page.getByRole('button', { name: /Comments panel/ }).click();
});

test('the choice is remembered for the next comment', async () => {
  await openComposerOn('a[href="/work/case-5"]');
  await expect(autoBox(page)).toBeChecked();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('toolbar', { name: 'Stagepin' }).getByRole('button', { name: 'Browse', exact: true }).click();
});

// "Add image" takes AVIF and iPhone HEIC files too. Both are converted to WebP in the
// browser; Chromium cannot decode HEIC itself, so that one goes through review-heic.js.
for (const [file, target] of [
  ['photo.avif', 'a[href="/work/case-6"]'],
  ['photo.heic', 'a[href="/work/case-1"]'],
] as const) {
  test(`an added ${file} is converted and attached`, async () => {
    await openComposerOn(target);
    await expect(page.getByRole('button', { name: 'Add image' })).toBeVisible();
    await page.getByLabel('Image file').setInputFiles(fileURLToPath(new URL(`./assets/${file}`, import.meta.url)));
    await expect(page.getByRole('img', { name: 'Image to attach' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Replace image' })).toBeVisible();
    const uploaded = page.waitForRequest((r) => r.url().startsWith(`${API}/v1/uploads`) && r.method() === 'POST');
    const comment = await post(`Photo ${file}`);
    expect((await uploaded).headers()['content-type']).toBe('image/webp');
    expect(comment.hasScreenshot).toBe(true);
  });
}

test('a file that is not an image is refused with a message', async () => {
  await openComposerOn('a[href="/work/case-3"]');
  await page.getByLabel('Image file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByRole('alert')).toContainText('PNG, JPEG, WebP, AVIF or HEIC');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('toolbar', { name: 'Stagepin' }).getByRole('button', { name: 'Browse', exact: true }).click();
});
