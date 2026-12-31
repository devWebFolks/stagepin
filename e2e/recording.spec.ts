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
  // Muted, as tests usually are, the page would be recorded without its sound.
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--auto-accept-this-tab-capture'], ignoreDefaultArgs: ['--mute-audio'] },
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
const setup = () => page.getByRole('dialog', { name: 'New recording' });
const begin = () => setup().getByRole('button', { name: 'Start recording' });
const bar = () => page.getByRole('toolbar', { name: 'Recording' });
const card = () => page.getByRole('dialog', { name: 'New video comment' });
const thread = () => page.getByRole('dialog', { name: /^Comment \d+ thread$/ });
// The newest one: the page before stays until the next one is there.
const inside = () => page.locator('iframe[name="stagepin-recording"]').last().contentFrame();
const startRecording = async () => {
  await record().click();
  await begin().click();
  await expect(bar()).toBeVisible({ timeout: 10_000 });
};
/** The length of the recording on the card, in seconds. */
const length = () => card().locator('video').evaluate((v: HTMLVideoElement) => (Number.isFinite(v.duration) ? v.duration : 0));
/** How loud the recording on the card is, between two moments in seconds. */
const loudness = (from: number, to: number) =>
  card()
    .locator('video')
    .evaluate(
      async (v: HTMLVideoElement, [a, b]) => {
        const sound = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(await (await fetch(v.src)).arrayBuffer());
        const wave = sound.getChannelData(0).slice(a! * 48_000, b! * 48_000);
        return Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
      },
      [from, to],
    );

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

  // The microphone is on and hears them before anything is recorded; the page is not recorded unless they ask.
  await record().click();
  await expect(setup().getByRole('switch', { name: 'Microphone' })).toBeChecked();
  await expect(setup().getByRole('switch', { name: 'Page sound' })).not.toBeChecked();
  await expect(setup().getByText('Up to 5 minutes')).toBeVisible();
  // The test microphone beeps once a second.
  const loudest = () => setup().locator('.rec-mic i').nth(2).evaluate((bar: HTMLElement) => Number(/[\d.]+/.exec(bar.style.transform)![0]));
  await expect.poll(loudest, { intervals: [50] }).toBeGreaterThan(0.4);
  await expect(begin()).toBeFocused();
  expect(await withoutHand(page)).toEqual([]);
  await shot(page, 'record-setup');
  await page.keyboard.press('Escape');
  await expect(setup()).toHaveCount(0);

  await startRecording();
  await expect(bar().getByText(/^4:5\d left$/)).toBeVisible();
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
  await begin().click();
  await page.locator('.rec-count').waitFor();
  await shot(page, 'countdown');
  await page.keyboard.press('Escape');
  await expect(page.locator('.rec-count')).toHaveCount(0);
  await expect(record()).toBeVisible();
});

test('Cmd+R and links to other sites do not end the recording', async () => {
  await page.context().route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'Another site' }));
  await startRecording();
  await page.evaluate(() => {
    const link = Object.assign(document.createElement('a'), { id: 'away', href: 'https://example.com/', textContent: 'Another site' });
    link.style.cssText = 'position:fixed;top:100px;left:10px;z-index:9';
    document.body.append(link);
  });
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.locator('#away').click()]);
  await expect(tab.getByText('Another site')).toBeVisible();
  await tab.close();
  await expect(page.getByText('Other sites are not recorded. It opened in a new tab.')).toBeVisible();
  await expect(bar()).toBeVisible();

  await page.keyboard.press('Control+r');
  await expect(inside().getByRole('button', { name: 'Get started' })).toBeVisible();
  // Changed, and then loaded again.
  await inside().getByRole('button', { name: 'Get started' }).click();
  await expect(inside().locator('#clicks')).toHaveText('1');
  await page.keyboard.press('F5');
  await expect(inside().locator('#clicks')).toHaveText('0');
  await expect(bar()).toBeVisible();
  await bar().getByRole('button', { name: 'Cancel' }).click();
  await expect(modeSwitch(page)).toBeVisible();
});

test('a site that forbids frames is recorded over its pages all the same', async () => {
  await guest.addCookies([{ name: 'fixture-no-frames', value: '1', url: STAGING }]);
  await page.reload();
  await expect(record()).toBeVisible();
  await startRecording();
  await page.getByRole('link', { name: 'Pricing' }).click();
  const heading = inside().getByRole('heading').first();
  await expect(heading).toBeVisible();
  const at = () => page.evaluate(() => document.querySelector('stagepin-root')!.shadowRoot!.querySelector<HTMLIFrameElement>('iframe[name="stagepin-recording"]')?.contentWindow!.location.pathname);
  expect(await at()).toBe('/plain/pricing.html');
  await expect(inside().locator('stagepin-root')).toHaveCount(0);
  await shot(page, 'recording-forbidden-frame');

  // From there on, back, forward and once more.
  await inside().getByRole('link', { name: 'Home' }).click();
  await expect(inside().getByRole('button', { name: 'Get started' })).toBeVisible();
  await inside().getByRole('button', { name: 'Get started' }).click();
  await expect(inside().locator('#clicks')).toHaveText('1');
  await page.evaluate(() => history.back());
  await expect.poll(at).toBe('/plain/pricing.html');
  await page.evaluate(() => history.forward());
  await expect.poll(at).not.toBe('/plain/pricing.html');
  await page.evaluate(() => history.go(-2));
  await expect(page.locator('iframe[name="stagepin-recording"]')).toHaveCount(0);
  await expect(bar()).toBeVisible();
  await page.getByRole('link', { name: 'Pricing' }).click();
  await expect(heading).toBeVisible();
  await page.keyboard.press('Control+r');
  await expect(heading).toBeVisible();
  await expect(bar()).toBeVisible();
  await bar().getByRole('button', { name: 'Done' }).click();
  await expect(card().getByText('Uploaded')).toBeVisible({ timeout: 15_000 });
  const sent = page.waitForRequest((r) => r.url().endsWith('/v1/comments') && r.method() === 'POST');
  await card().getByRole('button', { name: 'Post' }).click();
  const { moments, pageUrl } = (await sent).postDataJSON();
  expect(pageUrl).toBe(`${STAGING}/plain/`);
  expect(moments.filter((m: { kind: string }) => m.kind === 'page').length).toBeGreaterThan(3);
  await expect(thread()).toBeVisible();
  await expect(page).toHaveURL(`${STAGING}/plain/`);
  await expect.poll(() => page.evaluate(() => JSON.stringify(history.state))).not.toContain('stagepinStep');
  await guest.clearCookies({ name: 'fixture-no-frames' });
  await page.keyboard.press('Escape');
});

test('the microphone and the page sound are turned on and off before and during a recording', async () => {
  // A page that hums.
  await page.evaluate(() => {
    const audio = new AudioContext();
    const tone = audio.createOscillator();
    tone.connect(audio.destination);
    tone.start();
    Object.assign(window, { hum: audio });
  });
  await record().click();
  const mic = setup().getByRole('switch', { name: 'Microphone' });
  const sound = setup().getByRole('switch', { name: 'Page sound' });
  await expect(mic).toBeChecked();
  await mic.click();
  await sound.click();
  await expect(mic).not.toBeChecked();
  await expect(sound).toBeChecked();
  await shot(page, 'record-setup-page-sound');
  const sounds = drive.sounds.length;
  await begin().click();
  await expect(bar().getByText('Microphone is off')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(2000);
  await bar().getByRole('button', { name: 'Turn the page sound off' }).click();
  await shot(page, 'recording-silent');
  await page.waitForTimeout(2500);
  await bar().getByRole('button', { name: 'Done' }).click();
  await expect(card().getByText('Uploaded')).toBeVisible({ timeout: 15_000 });
  // The page is heard until its sound was turned off, and nobody waits for the words of a silent recording.
  expect(await loudness(0.5, 1.5)).toBeGreaterThan(0.05);
  expect(await loudness(3, 4)).toBeLessThan(0.005);
  expect(drive.sounds).toHaveLength(sounds);

  // The same choice the next time. The microphone comes in half way, and there is something to write down.
  await card().getByRole('button', { name: 'Record again' }).click();
  await expect(mic).not.toBeChecked();
  await expect(sound).toBeChecked();
  await sound.click();
  await begin().click();
  await expect(bar()).toBeVisible({ timeout: 10_000 });
  await expect(bar().getByRole('button', { name: /page sound/ })).toHaveCount(0);
  await page.waitForTimeout(1500);
  await bar().getByRole('button', { name: 'Turn the microphone on' }).click();
  await expect(bar().locator('.rec-mic')).toBeVisible();
  await page.waitForTimeout(1500);
  await bar().getByRole('button', { name: 'Turn the microphone off' }).click();
  await expect(bar().getByText('Microphone is off')).toBeVisible();
  await bar().getByRole('button', { name: 'Done' }).click();
  await expect(card().getByText('Uploaded')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => drive.sounds.length).toBe(sounds + 1);
  // The picture from before the first sound is there too.
  await expect.poll(length).toBeGreaterThan(2.8);
  await card().getByRole('button', { name: 'Delete' }).click();

  await record().click();
  await mic.click();
  await expect(mic).toBeChecked();
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as unknown as { hum: AudioContext }).hum.close());
});

test('the last seconds stand out, and the recording ends by itself after five minutes', async () => {
  await startRecording();
  // The clock of the page jumps ahead.
  await page.evaluate(() => {
    const now = performance.now.bind(performance);
    let ahead = 272_000;
    performance.now = () => now() + ahead;
    Object.assign(window, { jump: () => (ahead = 301_000), back: () => delete (performance as { now?: unknown }).now });
  });
  await expect(bar().locator('.rec-last')).toHaveText(/^0:2\d left$/);
  await shot(page, 'recording-last-seconds');
  await page.evaluate(() => (window as unknown as { jump: () => void }).jump());
  await expect(card().getByText('A recording can be up to 5 minutes, so it ended there.')).toBeVisible();
  await page.evaluate(() => (window as unknown as { back: () => void }).back());
  await card().getByRole('button', { name: 'Delete' }).click();
});

test('a site that forbids microphones says so before the recording', async () => {
  await page.evaluate(() => Object.defineProperty(document, 'featurePolicy', { configurable: true, value: { allowsFeature: (name: string) => name !== 'microphone' } }));
  await record().click();
  await expect(setup().getByText('This site does not allow microphones')).toBeVisible();
  await expect(setup().getByRole('switch', { name: 'Microphone' })).toBeDisabled();
  await shot(page, 'record-setup-forbidden');
  // The panel listens to the keyboard once it has the focus.
  await expect(begin()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(setup()).toHaveCount(0);
  await page.evaluate(() => delete (document as { featurePolicy?: unknown }).featurePolicy);
});

test('without a microphone the video is recorded all the same, and the bar says so', async () => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await record().click();
  await expect(setup().getByText('Blocked. Allow it next to the address bar.')).toBeVisible();
  await shot(page, 'record-setup-denied');
  await begin().click();
  await expect(bar().getByText('Microphone is off')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1000);
  await bar().getByRole('button', { name: 'Done' }).click();
  await expect.poll(length).toBeGreaterThan(0.8);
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
  await begin().click();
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
