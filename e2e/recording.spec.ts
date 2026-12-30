import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { FakeVimeo } from './fake-vimeo';
import { commentMode, commentsButton, createReviewLink, DASHBOARD, DEV_EMAIL, joinAsGuest, modeSwitch, signInDashboard, STAGING, withoutHand } from './helpers';

// Screen recordings from start to end: the owner connects Vimeo in the dashboard, a guest
// records over two pages, and the video with its words is in the thread and in the dashboard.
// The browser shares the tab and gives a microphone by itself; Vimeo is a fake on port 8797.

test.use({
  channel: 'chromium',
  // Not --use-fake-ui-for-media-stream: it would share a black screen instead of this tab.
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--auto-accept-this-tab-capture'] },
});
test.describe.configure({ mode: 'serial' });

const vimeo = new FakeVimeo();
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
  await vimeo.start();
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
  await vimeo.stop();
});

test('without an account there is no Record button; the owner connects Vimeo next to Slack', async () => {
  await expect(page.getByRole('button', { name: 'Responsive', exact: true })).toBeVisible();
  await expect(record()).toHaveCount(0);

  await dashboard.goto(`${DASHBOARD}/projects/${site}/notifications`);
  await expect(dashboard.getByRole('heading', { name: 'Screen recordings' })).toBeVisible();
  await shot(dashboard, 'vimeo-off');
  await dashboard.getByRole('button', { name: 'Connect Vimeo' }).click();
  await dashboard.getByRole('link', { name: 'Cancel' }).click();
  await expect(dashboard).toHaveURL(`${DASHBOARD}/projects/${site}/notifications`);

  // An account where everyone could watch the videos is refused, and the reason is on screen.
  vimeo.onlyPublic = true;
  await dashboard.getByRole('button', { name: 'Connect Vimeo' }).click();
  await dashboard.getByRole('link', { name: 'Allow' }).click();
  await expect(dashboard.getByText('cannot keep videos private')).toBeVisible();
  vimeo.onlyPublic = false;

  await dashboard.getByRole('button', { name: 'Connect Vimeo' }).click();
  await dashboard.getByRole('link', { name: 'Allow' }).click();
  await expect(dashboard.getByText('Videos go to WebFolks Video')).toBeVisible();
  await shot(dashboard, 'vimeo-on');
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

  vimeo.failUploads = 1; // a lost connection, which is tried again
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
  const kept = [...vimeo.videos.values()].at(-1)!;
  expect(kept.received).toBe(kept.size);
  await shot(page, 'thread-preparing');
});

test('the player and the words show up in the thread and in the dashboard', async () => {
  const video = [...vimeo.videos.values()].at(-1)!;
  video.ready = true;
  video.words = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nThis button is hard to notice.\n\n00:00:04.500 --> 00:00:06.000\nAnd the prices are too close.\n';
  // Coming back to the tab asks for news: the first answer starts the check, the next one has the result.
  await page.reload();
  await page.waitForTimeout(500);
  await page.reload();
  await commentsButton(page).click();
  await expect(page.getByText(/^Video 0:0\d$/)).toBeVisible();
  await page.getByRole('button', { name: /^Show comment \d+ on the page/ }).filter({ hasText: 'Video' }).click();
  await expect(thread().locator('iframe')).toHaveAttribute('src', /\/player\/\d+\?h=abc123$/);
  await thread().getByRole('button', { name: '0:04 And the prices are too close.' }).click();
  await expect(thread().locator('iframe')).toHaveAttribute('src', /autoplay=1#t=4s$/);
  // Once: under the video, not above it too.
  await expect(thread().getByText('This button is hard to notice.')).toHaveCount(1);
  await shot(page, 'thread-ready');

  await dashboard.goto(`${DASHBOARD}/projects/${site}`);
  await expect(dashboard.getByText(/^Video 0:0\d$/).first()).toBeVisible();
  await dashboard.getByText('This button is hard to notice.').first().click();
  const sheet = dashboard.getByRole('dialog');
  await sheet.getByRole('button', { name: '0:01 This button is hard to notice.' }).click();
  await expect(sheet.locator('iframe')).toHaveAttribute('src', /autoplay=1#t=1s$/);
  await shot(dashboard, 'dashboard-sheet');
});

test('cancel and delete can be undone, and what is thrown away leaves Vimeo', async () => {
  await startRecording();
  await page.waitForTimeout(1000);
  await bar().getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Recording canceled')).toBeVisible();
  await expect(modeSwitch(page)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card().getByText('Uploaded')).toBeVisible({ timeout: 15_000 });
  await card().getByRole('button', { name: 'Delete' }).click();
  await shot(page, 'deleted');
  const id = [...vimeo.videos.keys()].at(-1)!;
  await expect.poll(() => vimeo.deleted, { timeout: 15_000 }).toContain(`/videos/${id}`);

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

test('the owner disconnects Vimeo and Record is gone', async () => {
  await dashboard.goto(`${DASHBOARD}/projects/${site}/notifications`);
  await dashboard.getByRole('button', { name: 'Disconnect' }).click();
  await dashboard.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(dashboard.getByText('Vimeo disconnected')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Responsive', exact: true })).toBeVisible();
  await expect(record()).toHaveCount(0);
});
