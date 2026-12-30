import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { FakeDrive } from './fake-drive';
import { FakeVimeo } from './fake-vimeo';
import { commentMode, commentsButton, createReviewLink, DASHBOARD, DEV_EMAIL, joinAsGuest, modeSwitch, signInDashboard, STAGING, withoutHand } from './helpers';

// Screen recordings from start to end: the owner connects Google Drive in the dashboard, a guest
// records over two pages, and the video with its words is in the thread and in the dashboard.
// The browser shares the tab and gives a microphone by itself; Google and Groq are a fake on port 8796.

test.use({
  channel: 'chromium',
  // Not --use-fake-ui-for-media-stream: it would share a black screen instead of this tab.
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--auto-accept-this-tab-capture'] },
});
test.describe.configure({ mode: 'serial' });

const drive = new FakeDrive();
const SAID = [
  { start: 1, end: 3, text: ' This button is hard to notice.', no_speech_prob: 0.01 },
  { start: 4.5, end: 6, text: ' And the prices are too close.', no_speech_prob: 0.01 },
];
let owner: BrowserContext;
let guest: BrowserContext;
let dashboard: Page;
let page: Page;
let site: string;

const shot = async (on: Page, name: string) => {
  if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const record = () => page.getByRole('button', { name: 'Record', exact: true });
const bar = () => page.getByRole('toolbar', { name: 'Recording' });
const card = () => page.getByRole('dialog', { name: 'New video comment' });
const thread = () => page.getByRole('dialog', { name: /^Comment \d+ thread$/ });
const inside = () => page.frameLocator('iframe[name="stagepin-recording"]');
const startRecording = async () => {
  await record().click();
  await expect(bar()).toBeVisible({ timeout: 10_000 });
};

test.beforeAll(async ({ browser }) => {
  await drive.start();
  owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await signInDashboard(owner, DEV_EMAIL);
  dashboard = await owner.newPage();
  const link = await createReviewLink(owner);
  await dashboard.goto(`${DASHBOARD}/projects`);
  site = await dashboard.evaluate(async () => {
    const res = await fetch('http://localhost:8787/v1/projects', { headers: { Authorization: `Bearer ${localStorage.getItem('stagepin:dashboard-session')}` } });
    const { projects } = (await res.json()) as { projects: { id: string; publicKey: string }[] };
    return projects.find((p) => p.publicKey === 'proj_dev0000000000001')!.id;
  });
  guest = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
  page = await guest.newPage();
  await page.goto(link);
  await joinAsGuest(page, 'Olena', 'recording-olena@client.com');
});
test.afterAll(async () => {
  await owner.close();
  await guest.close();
  await drive.stop();
});

test('without an account there is no Record button; the owner connects Google Drive in Settings', async () => {
  await expect(page.getByRole('button', { name: 'Responsive', exact: true })).toBeVisible();
  await expect(record()).toHaveCount(0);

  const settings = `${DASHBOARD}/projects/${site}/settings`;
  const connect = dashboard.getByRole('button', { name: 'Connect Google Drive' });
  await dashboard.goto(settings);
  await expect(dashboard.getByRole('heading', { name: 'Screen recordings' })).toBeVisible();
  await expect(dashboard.getByText('Videos go to your Vimeo account.')).toBeVisible();
  await expect(dashboard.getByRole('button', { name: /Vimeo/ })).toHaveCount(0);
  await shot(dashboard, 'drive-off');
  await connect.click();
  await dashboard.getByRole('link', { name: 'Cancel' }).click();
  await expect(dashboard).toHaveURL(settings);

  // An account that cannot show the videos to reviewers is refused, and the reason is on screen.
  drive.noSharing = true;
  await connect.click();
  await dashboard.getByRole('link', { name: 'Allow' }).click();
  await expect(dashboard.getByText('cannot share files by link')).toBeVisible();
  drive.noSharing = false;

  await connect.click();
  await dashboard.getByRole('link', { name: 'Allow' }).click();
  await expect(dashboard).toHaveURL(settings);
  await expect(dashboard.getByText('Videos go to videos@webfolks.test')).toBeVisible();
  await shot(dashboard, 'drive-on');
});

test('a guest records over two pages, and the comment is where they began', async () => {
  await page.reload();
  await commentMode(page);
  await expect(record()).toBeVisible();
  await shot(page, 'record-button');

  await startRecording();
  await expect(modeSwitch(page)).toBeHidden();
  // The keys of the widget are off, the page works.
  await page.keyboard.press('c');
  await page.keyboard.press('Escape');
  await expect(bar()).toBeVisible();
  const button = page.getByRole('button', { name: 'Get started' });
  await button.hover();
  await page.waitForTimeout(1500);
  await button.click();
  await expect(page.locator('#clicks')).toHaveText('1');
  expect(await withoutHand(page)).toEqual([]);
  await shot(page, 'recording');

  await bar().getByRole('button', { name: 'Pause' }).click();
  await expect(bar().getByRole('button', { name: 'Resume' })).toBeVisible();
  await bar().getByRole('button', { name: 'Resume' }).click();

  // The next page opens over this one, and the recording goes on.
  await page.getByRole('link', { name: 'Pricing' }).click();
  await expect(inside().getByRole('heading').first()).toBeVisible();
  await expect(inside().locator('stagepin-root')).toHaveCount(0);
  await expect(bar()).toBeVisible();
  await page.waitForTimeout(500); // the new page is being followed by now
  await inside().getByRole('heading').first().hover();
  await page.waitForTimeout(1500);
  await shot(page, 'recording-next-page');

  drive.segments = SAID;
  drive.failUploads = 1; // broken off half way, which is tried again
  await bar().getByRole('button', { name: 'Done' }).click();
  await expect(card()).toBeVisible();
  await expect(card().getByText('Uploaded')).toBeVisible({ timeout: 15_000 });
  // The preview starts at the beginning, and the light page is in the picture.
  const video = card().locator('video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime === 0 && !v.seeking && v.duration > 3 && v.duration < 20)).toBe(true);
  const { width, light } = await video.evaluate((v: HTMLVideoElement) => {
    const ctx = Object.assign(document.createElement('canvas'), { width: 100, height: 60 }).getContext('2d')!;
    ctx.drawImage(v, 0, 0, 100, 60);
    const { data } = ctx.getImageData(0, 0, 100, 60);
    return { width: v.videoWidth, light: data.filter((x, i) => i % 4 === 0 && x > 200).length / 6000 };
  });
  expect(width).toBeGreaterThan(600);
  expect(light).toBeGreaterThan(0.5);
  expect(await withoutHand(page)).toEqual([]);
  await shot(page, 'review-card');

  const sent = page.waitForRequest((r) => r.url().endsWith('/v1/comments') && r.method() === 'POST');
  await card().getByRole('button', { name: 'Post' }).click();
  const { moments, anchor, pageUrl } = (await sent).postDataJSON();
  expect(pageUrl).toBe(`${STAGING}/plain/`);
  expect(anchor.selector).toBe('#get-started');
  expect(moments.map((m: { kind: string; path: string; tag?: string }) => [m.kind, m.path, m.tag])).toEqual(
    expect.arrayContaining([
      ['page', '/plain', undefined],
      ['point', '/plain', 'button'],
      ['click', '/plain', 'button'],
      ['page', '/plain/pricing.html', undefined],
      ['point', '/plain/pricing.html', 'h2'],
    ]),
  );

  await expect(thread()).toBeVisible();
  await expect(page.locator('iframe[name="stagepin-recording"]')).toHaveCount(0);
  await expect(page).toHaveURL(`${STAGING}/plain/`);
  await expect(thread().getByText('Preparing the video')).toBeVisible();
  const kept = drive.videos.at(-1)!;
  // All of it, from the first byte of a WebM or MP4 on, although a half was sent twice.
  expect(kept.bytes.length).toBe(kept.size);
  expect(kept.bytes.subarray(0, 12).toString('latin1')).toMatch(/^\x1aE\xdf\xa3|ftyp/);
  expect(drive.sounds).toHaveLength(1);
  expect(drive.sounds[0]!.type).toMatch(/^audio\/(webm|mp4)$/);
  await shot(page, 'thread-preparing');
});

test('the player and the words show up in the thread and in the dashboard', async () => {
  drive.videos.at(-1)!.ready = true;
  // Coming back to the tab asks for news: the first answer starts the check, the next one has the result.
  await page.reload();
  await page.waitForTimeout(500);
  await page.reload();
  await commentsButton(page).click();
  await expect(page.getByText(/^Video 0:0\d$/)).toBeVisible();
  await page.getByRole('button', { name: /^Show comment \d+ on the page/ }).filter({ hasText: 'Video' }).click();
  await expect(thread().locator('iframe')).toHaveAttribute('src', /\/file\/d\/\w+\/preview$/);
  await thread().getByRole('button', { name: '0:04 And the prices are too close.' }).click();
  await expect(thread().locator('iframe')).toHaveAttribute('src', /\/preview\?t=4$/);
  // Once: under the video, not above it too.
  await expect(thread().getByText('This button is hard to notice.')).toHaveCount(1);
  await shot(page, 'thread-ready');

  await dashboard.goto(`${DASHBOARD}/projects/${site}`);
  await expect(dashboard.getByText(/^Video 0:0\d$/).first()).toBeVisible();
  await dashboard.getByText('This button is hard to notice.').first().click();
  const sheet = dashboard.getByRole('dialog');
  await sheet.getByRole('button', { name: '0:01 This button is hard to notice.' }).click();
  await expect(sheet.locator('iframe')).toHaveAttribute('src', /\/preview\?t=1$/);
  await shot(dashboard, 'dashboard-sheet');
});

test('cancel and delete can be undone, and what is thrown away leaves the Drive', async () => {
  await startRecording();
  await page.waitForTimeout(1000);
  await bar().getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Recording canceled')).toBeVisible();
  await expect(modeSwitch(page)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card().getByText('Uploaded')).toBeVisible({ timeout: 15_000 });
  await card().getByRole('button', { name: 'Delete' }).click();
  await shot(page, 'deleted');
  const { id } = drive.videos.at(-1)!;
  await expect.poll(() => drive.deleted, { timeout: 15_000 }).toContain(id);

  // Esc while it counts down.
  await record().click();
  await page.locator('.rec-count').waitFor();
  await shot(page, 'countdown');
  await page.keyboard.press('Escape');
  await expect(page.locator('.rec-count')).toHaveCount(0);
  await expect(record()).toBeVisible();
});

test('without a microphone the video is recorded all the same, and the bar says so', async () => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await startRecording();
  await expect(bar().getByText('Microphone is off')).toBeVisible();
  await page.waitForTimeout(1000);
  await bar().getByRole('button', { name: 'Done' }).click();
  await card().getByLabel('Note').fill('Look at the menu');
  await card().getByLabel('Note').press('Enter');
  await expect(thread().getByText('Look at the menu')).toBeVisible({ timeout: 15_000 });
});

test('a refused question leaves everything as it was', async () => {
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.keyboard.press('Escape');
  await record().click();
  await expect(page.getByText('Nothing was recorded. Press Record to try again.')).toBeVisible();
  await expect(modeSwitch(page)).toBeVisible();
});

test('the owner disconnects Google Drive and Record is gone', async () => {
  await dashboard.goto(`${DASHBOARD}/projects/${site}/settings`);
  await dashboard.getByRole('button', { name: 'Disconnect' }).click();
  await dashboard.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(dashboard.getByText('Google Drive disconnected')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Responsive', exact: true })).toBeVisible();
  await expect(record()).toHaveCount(0);
});

// The dashboard does not offer Vimeo yet, the rest of it is there.
test('the same recorder uploads to Vimeo', async () => {
  const vimeo = new FakeVimeo();
  await vimeo.start();
  try {
    await dashboard.evaluate(async (id) => {
      const call = async (path: string, body?: unknown) => {
        const headers = { Authorization: `Bearer ${localStorage.getItem('stagepin:dashboard-session')}`, 'Content-Type': 'application/json' };
        const res = await fetch(`http://localhost:8787/v1/projects/${id}/recordings${path}`, { method: body === undefined ? 'DELETE' : 'POST', headers, body: body === undefined ? null : JSON.stringify(body) });
        return res.json();
      };
      const { url } = await call('/vimeo/authorize', {});
      await call('/vimeo/oauth', { code: 'good', state: new URL(url).searchParams.get('state') });
    }, site);
    await page.reload();
    await commentMode(page);
    vimeo.failUploads = 1;
    await startRecording();
    await page.waitForTimeout(1000);
    await bar().getByRole('button', { name: 'Done' }).click();
    await expect(card().getByText('Uploaded')).toBeVisible({ timeout: 15_000 });
    const kept = [...vimeo.videos.values()].at(-1)!;
    expect(kept.received).toBe(kept.size);
    await card().getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => vimeo.deleted, { timeout: 15_000 }).toContain(`/videos/${kept.id}`);
  } finally {
    await vimeo.stop();
  }
});
