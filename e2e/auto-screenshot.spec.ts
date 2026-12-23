import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, center, DASHBOARD, DEV_EMAIL, signInDashboard, widgetSignIn, openThread, pickMode, hidePanel, showPanel } from './helpers';

// Every comment gets a picture of the visible viewport (without the widget), silently; the
// project's owner can turn that off. The reviewer can add up to five images of their own.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let page: Page;

const PAGE = '/webflow-cms/';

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
  await pickMode(page);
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
  return json.comment as { number: number; hasScreenshot: boolean; imageCount: number };
}

test('a screenshot is attached without a word about it in the form', async () => {
  await page.mouse.wheel(0, 400);
  await openComposerOn('a[href="/work/case-4"]');
  const form = page.getByRole('form', { name: 'New comment' });
  await expect(form).toBeVisible();
  await expect(form).not.toContainText(/screenshot/i);
  await expect(form.getByRole('checkbox')).toHaveCount(0);
  const uploaded = page.waitForRequest((r) => r.url().startsWith(`${API}/v1/uploads`) && r.method() === 'POST');
  // The screenshot follows the comment in the background; nobody waits for it.
  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  const created = await post('Screenshot taken for me');
  expect(created.hasScreenshot).toBe(false);
  // Screenshots are re-encoded as WebP before upload to keep storage small.
  expect((await uploaded).headers()['content-type']).toBe('image/webp');
  const comment = (await (await attached).json()).comment as { number: number; hasScreenshot: boolean };
  expect(comment.hasScreenshot).toBe(true);

  const thread = await openThread(page, comment.number);
  await thread.getByText('Details').click();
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
  await hidePanel(page);
});

test('the screenshot shows the page as it was when the composer opened', async () => {
  // What the renderer used to get wrong: an element that sticks, a WebGL canvas that can only
  // be read in the frame it was drawn in, and a page that changes before Post.
  await page.evaluate(() => {
    const box = (css: string, tag = 'div'): HTMLElement => Object.assign(document.createElement(tag), { style: `position:absolute;width:60px;height:60px;${css}` });
    const rail = box('left:0;top:0;height:3000px;z-index:50');
    const sticky = box('position:sticky;top:100px;background:rgb(255,0,0)');
    rail.append(sticky);
    const canvas = box('position:fixed;left:0;top:200px;z-index:50', 'canvas') as HTMLCanvasElement;
    const later = box('position:fixed;left:0;top:300px;z-index:50;background:rgb(0,0,255)');
    for (const el of [rail, canvas, later]) el.className = 'shot-probe';
    later.id = 'changes-later';
    document.body.append(rail, canvas, later);
    const gl = canvas.getContext('webgl')!;
    const draw = () => {
      gl.clearColor(0, 1, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (canvas.isConnected) requestAnimationFrame(draw);
    };
    draw();
  });
  await openComposerOn('a[href="/work/case-5"]');
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await page.evaluate(() => (document.getElementById('changes-later')!.style.background = 'rgb(255,255,0)'));
  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  const { number } = await post('As I saw it');
  await attached;
  const thread = await openThread(page, number);
  await thread.getByText('Details').click();
  const img = thread.getByRole('img', { name: 'Screenshot attached to the comment' });
  const colours = await img.evaluate(async (el: HTMLImageElement) => {
    const bitmap = await createImageBitmap(await (await fetch(el.src)).blob());
    const ctx = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const k = bitmap.width / document.documentElement.clientWidth;
    return [130, 230, 330].map((y) => Array.from(ctx.getImageData(30 * k, y * k, 1, 1).data.slice(0, 3), (v) => Math.round(v / 255)).join());
  });
  expect(colours).toEqual(['1,0,0', '0,1,0', '0,0,1']);
  await page.evaluate(() => document.querySelectorAll('.shot-probe').forEach((el) => el.remove()));
  await thread.getByRole('button', { name: 'Close comment' }).click();
  await hidePanel(page);
});

test('the owner turns it off in the project settings and the next comment has none', async () => {
  const dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await dash.getByRole('link', { name: 'Settings' }).click();
  const toggle = dash.getByRole('switch', { name: 'Take a screenshot with every comment' });
  await expect(toggle).toBeChecked();
  try {
    await toggle.click();
    await expect(dash.getByText('Automatic screenshots are off')).toBeVisible();
    await expect(toggle).not.toBeChecked();

    await page.reload();
    let uploads = 0;
    const count = (r: { url: () => string }) => void (r.url().startsWith(`${API}/v1/uploads`) && uploads++);
    page.on('request', count);
    await openComposerOn('a[href="/work/case-2"]');
    const { number, hasScreenshot } = await post('No screenshot here');
    expect(hasScreenshot).toBe(false);
    await expect(page.locator(`[data-pin-number="${number}"]`)).toBeVisible();
    await page.waitForTimeout(1500);
    page.off('request', count);
    expect(uploads).toBe(0);
  } finally {
    if (!(await toggle.isChecked())) await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(dash.getByText('Automatic screenshots are on')).toBeVisible();
    await dash.close();
  }
  await page.reload();
});

test('with the sidebar open the screenshot shows the page without the room beside it', async () => {
  await showPanel(page);
  await page.waitForTimeout(600);
  const target = page.locator('a[href="/work/case-2"]').first();
  await target.scrollIntoViewIfNeeded();
  const { x, y } = await center(target);
  await page.mouse.click(x, y);
  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  const comment = await post('Beside the sidebar');
  await attached;
  const thread = await openThread(page, comment.number);
  await thread.getByText('Details').click();
  const shot = thread.getByRole('img', { name: 'Screenshot attached to the comment' });
  // 1280 without the sidebar's 240, by 800 without the bar's 48.
  await expect.poll(() => shot.evaluate((img: HTMLImageElement) => Math.round((100 * img.naturalWidth) / Math.max(1, img.naturalHeight)))).toBe(138);
  await thread.getByRole('button', { name: 'Close comment' }).click();
  await hidePanel(page);
});

test('up to five images go with one comment, and any of them can be taken out again', async () => {
  const png = (name: string) => ({
    name,
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
  });
  await openComposerOn('a[href="/work/case-3"]');
  const picked = page.getByRole('list', { name: 'Images to attach' }).getByRole('img');
  await page.getByLabel('Choose files').setInputFiles([png('a.png'), png('b.png'), png('c.png')]);
  await expect(picked).toHaveCount(3);
  // Three more: two fit, and the form says why the last one is missing.
  await page.getByLabel('Choose files').setInputFiles([png('d.png'), png('e.png'), png('f.png')]);
  await expect(picked).toHaveCount(5);
  await expect(page.getByRole('alert')).toContainText('up to 5 files');
  await expect(page.getByRole('button', { name: 'Attach files' })).toBeDisabled();
  await page.getByRole('button', { name: 'Remove image 5' }).click();
  await expect(picked).toHaveCount(4);
  await expect(page.getByRole('alert')).toHaveCount(0);

  const attached = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments/`) && r.request().method() === 'PATCH');
  const comment = await post('Four images');
  expect(comment.imageCount).toBe(4);
  await attached;
  const thread = await openThread(page, comment.number);
  await thread.getByText('Details').click();
  await expect(thread.getByRole('img', { name: /^Image \d attached to the comment$/ })).toHaveCount(4);
  await expect(thread.getByRole('img', { name: 'Screenshot attached to the comment' })).toBeVisible();
  await thread.getByRole('button', { name: 'Close comment' }).click();
  await hidePanel(page);
});

// "Attach files" takes AVIF and iPhone HEIC files too. Both are converted to WebP in the
// browser; Chromium cannot decode HEIC itself, so that one goes through review-heic.js.
for (const [file, target] of [
  ['photo.avif', 'a[href="/work/case-6"]'],
  ['photo.heic', 'a[href="/work/case-1"]'],
] as const) {
  test(`an added ${file} is converted and attached`, async () => {
    await openComposerOn(target);
    await page.getByRole('textbox', { name: 'Comment' }).fill('A photo');
    await expect(page.getByRole('button', { name: 'Attach files' })).toBeEnabled();
    await page.getByLabel('Choose files').setInputFiles(fileURLToPath(new URL(`./assets/${file}`, import.meta.url)));
    await expect(page.getByRole('img', { name: 'Image 1 to attach' })).toBeVisible({ timeout: 15_000 });
    const uploaded = page.waitForRequest((r) => r.url().startsWith(`${API}/v1/uploads`) && r.method() === 'POST');
    const comment = await post(`Photo ${file}`);
    expect((await uploaded).headers()['content-type']).toBe('image/webp');
    expect(comment.imageCount).toBe(1);
  });
}

test('a file that could run is refused with a message', async () => {
  await openComposerOn('a[href="/work/case-3"]');
  await page.getByLabel('Choose files').setInputFiles({ name: 'page.html', mimeType: 'text/html', buffer: Buffer.from('hello') });
  await expect(page.getByRole('alert')).toContainText("page.html is a type of file that can't be added");
  await page.getByRole('button', { name: 'Cancel' }).click();
});
