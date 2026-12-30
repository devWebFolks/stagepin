import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, DASHBOARD, dashboardSession, signInDashboard, STAGING, withoutHand } from './helpers';

// The dashboard's own pages: the sites as cards and as a list, the sidebar, the archive,
// the plan and the person's settings. Uses an account of its own, with sites made through the API.
// SHOTS=<dir> also saves screenshots for review.

test.describe.configure({ mode: 'serial' });

const EMAIL = 'sites@stagepin.local';
const IP = '203.0.113.90';
let member: BrowserContext;
let page: Page;
let token = '';

async function shot(name: string) {
  if (process.env.SHOTS) await page.screenshot({ fullPage: name.startsWith('plan'), path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
}
const noSidewaysScroll = async () =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
const card = (name: string) => page.getByRole('article', { name });

async function call(method: string, path: string, data?: unknown, origin = DASHBOARD, auth = token) {
  const res = await member.request.fetch(`${API}/v1${path}`, {
    method,
    headers: { Origin: origin, Authorization: `Bearer ${auth}` },
    ...(data ? { data } : {}),
  });
  expect(res.ok(), `${method} ${path}: ${res.status()}`).toBe(true);
  return res.json();
}

/** A site, with comments and a picture of its page when `look` is given. */
async function addSite(name: string, host: string, look?: { title: string; colour: string; comments: number }) {
  const { project } = await call('POST', '/projects', { name, allowedHosts: look ? [host, 'localhost'] : [host] });
  if (!look) return;
  const { token: widget } = await call('POST', '/widget/member-token', { projectKey: project.publicKey, origin: STAGING });
  const canvas = await member.newPage();
  await canvas.setViewportSize({ width: 1440, height: 900 });
  await canvas.setContent(
    `<body style="margin:0;font:20px system-ui;background:${look.colour};color:#fff">
      <div style="padding:36px 64px;display:flex;gap:40px"><b style="flex:1">${name}</b><span>Work</span><span>About</span><span>Contact</span></div>
      <h1 style="font-size:104px;line-height:1;letter-spacing:-4px;max-width:900px;margin:120px 64px 32px">${look.title}</h1>
      <div style="margin:0 64px;display:inline-block;padding:20px 36px;border-radius:40px;background:#fff;color:#111">Get started</div>
    </body>`,
  );
  const picture = await canvas.screenshot();
  await canvas.close();
  const upload = async (): Promise<string> => {
    const res = await member.request.post(`${API}/v1/uploads?projectKey=${project.publicKey}`, {
      headers: { Origin: STAGING, Authorization: `Bearer ${widget}`, 'Content-Type': 'image/png' },
      data: picture,
    });
    expect(res.status()).toBe(201);
    return (await res.json()).screenshotPath;
  };
  await call('POST', `/site-preview?projectKey=${project.publicKey}`, { screenshotPath: await upload(), width: 1440 }, STAGING, widget);
  const screenshotPath = await upload();
  const fallback = { pageX: 1, pageY: 1, docWidth: 100, docHeight: 100 };
  for (let i = 0; i < look.comments; i++) {
    const body = {
      projectKey: project.publicKey,
      pageUrl: `${STAGING}/plain/`,
      body: ['The headline feels too big', 'Can we try another photo?', 'Typo in the menu'][i % 3],
      anchor: { selector: 'h1', tag: 'h1', text: '', attrs: {}, offset: { x: 0.5, y: 0.5 }, fallback },
      ...(i === 0 ? { screenshotPath } : {}),
    };
    await call('POST', '/comments', body, STAGING, widget);
  }
}

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  member.setDefaultTimeout(8000);
  await signInDashboard(member, EMAIL, IP);
  token = await dashboardSession(member);
  page = await member.newPage();
});

test.afterAll(() => member.close());

test('without sites the page offers the first one', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await expect(page.getByRole('heading', { name: 'Start by adding your first site' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New site' })).toHaveCount(1);
  await shot('sites-empty');
  await page.setViewportSize({ width: 320, height: 640 });
  await noSidewaysScroll();
  await shot('sites-empty-320');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'New site' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a site' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a card shows the picture of the site and where it stands', async () => {
  await addSite('Northwind Coffee', 'northwind.webflow.io', { title: 'Coffee worth waking up for', colour: '#3b2a20', comments: 3 });
  await addSite('Halden Architects', 'halden.webflow.io', { title: 'Quiet houses for loud places', colour: '#47604f', comments: 1 });
  await addSite('Lumen Health', 'lumen-health.webflow.io');
  await page.reload();
  await expect(card('Northwind Coffee')).toContainText('3 open comments');
  await expect(card('Northwind Coffee').locator('img')).toBeVisible();
  await expect(card('Halden Architects')).toContainText('1 open comment');
  await expect(card('Lumen Health')).toContainText('Finish setup');
  expect(await withoutHand(page)).toEqual([]);
  await card('Northwind Coffee').hover();
  await expect(card('Northwind Coffee').getByRole('link', { name: 'northwind.webflow.io' })).toHaveAttribute('href', /^http:\/\/localhost:5173\/\?review=[A-Za-z0-9_-]{43}$/);
  // The picture says what a click brings up, and only while the mouse is over the card.
  const says = (name: string, text: string) => card(name).getByText(text, { exact: true }).locator('..');
  await expect(says('Northwind Coffee', 'View comments')).toHaveCSS('opacity', '1');
  await expect(says('Halden Architects', 'View comments')).toHaveCSS('opacity', '0');
  await shot('sites-grid');
  // Copying the link and opening the site do not open the comments, which the rest of the card does.
  const address = card('Northwind Coffee').getByRole('link', { name: 'northwind.webflow.io' });
  const link = (await address.getAttribute('href'))!;
  await member.grantPermissions(['clipboard-read', 'clipboard-write']);
  await card('Northwind Coffee').getByRole('button', { name: 'Copy link' }).click();
  await expect(card('Northwind Coffee').getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await shot('sites-copied');
  const opened = member.waitForEvent('page');
  await address.click();
  await (await opened).close();
  await expect(page).toHaveURL(`${DASHBOARD}/projects`);
  // The code is not on this one yet, so there is no site to open.
  await expect(card('Lumen Health').getByRole('link', { name: 'lumen-health.webflow.io' })).toHaveCount(0);
  await card('Lumen Health').hover();
  await expect(says('Northwind Coffee', 'View comments')).toHaveCSS('opacity', '0');
  // Without the code on the site there are no comments yet: the click leads to the first steps.
  const setup = card('Lumen Health').locator('[aria-hidden]').getByText('Finish setup', { exact: true });
  await expect(setup.locator('..')).toHaveCSS('opacity', '1');
  await expect(card('Lumen Health').getByText('Copy link', { exact: true })).toHaveCount(0);
  await shot('sites-grid-setup');
  // The same for the keyboard.
  await page.mouse.move(0, 0);
  await expect(setup.locator('..')).toHaveCSS('opacity', '0');
  await card('Lumen Health').getByRole('link', { name: 'Lumen Health' }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(setup.locator('..')).toHaveCSS('opacity', '1');
  await card('Lumen Health').getByRole('button', { name: 'Actions for Lumen Health' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Rename', 'Archive']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  // Share is on the page of the site.
  await card('Northwind Coffee').getByRole('button', { name: 'Actions for Northwind Coffee' }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Open site', 'Rename', 'Archive']);
  await shot('sites-menu');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
});

test('a kept picture is not shown once the site has another one', async () => {
  const asked: string[] = [];
  const listen = (r: { url(): string; postData(): string | null }) => {
    if (r.url().endsWith('/projects/image-links')) asked.push(...(JSON.parse(r.postData() ?? '{}').paths ?? []));
  };
  page.on('request', listen);
  await page.reload();
  await expect(card('Northwind Coffee').locator('img')).toBeVisible();
  expect(asked).toEqual([]); // both come from the browser's own store
  const list = /\/v1\/projects(\?.*)?$/;
  await page.route(list, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    for (const site of json.projects ?? []) if (site.name === 'Northwind Coffee') site.previewShot = 'a-later-one';
    await route.fulfill({ response: res, json });
  });
  await page.reload();
  await expect(card('Northwind Coffee').locator('img')).toBeVisible();
  expect(asked).toEqual([expect.stringMatching(/\/preview\/a-later-one$/)]);
  await page.unroute(list);
  page.off('request', listen);
  await page.reload();
  // The shape of a sharing picture: 1200 x 630.
  const box = (await card('Northwind Coffee').locator('img').boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(1200 / 630, 1);
});

test('search, order and the view', async () => {
  const search = page.getByRole('searchbox', { name: 'Search sites' });
  await search.fill('lumen-h');
  await expect(page.getByRole('article')).toHaveCount(1);
  // Going into a site and back keeps the search.
  await page.getByRole('link', { name: 'Lumen Health' }).click();
  await expect(page.getByRole('heading', { name: 'Comments', exact: true })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Lumen Health');
  await page.goBack();
  await expect(page.getByRole('article')).toHaveCount(1);
  await search.fill('nothing like it');
  await page.getByRole('button', { name: 'Show all sites' }).click();
  await expect(page.getByRole('article')).toHaveCount(3);

  // All three are one's own, so there is nothing to tell apart.
  await expect(page.getByRole('group', { name: 'Show' })).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Sort by' }).click();
  await expect(page.getByRole('option', { name: 'Name' })).toBeVisible();
  // The list opens under the button and leaves it in sight.
  const button = (await page.getByRole('combobox', { name: 'Sort by' }).boundingBox())!;
  await expect.poll(async () => (await page.getByRole('listbox').boundingBox())!.y).toBeGreaterThanOrEqual(button.y + button.height);
  await shot('sites-sort');
  expect(await withoutHand(page)).toEqual([]);
  await page.getByRole('option', { name: 'Name' }).click();
  await expect(page.getByRole('article').first()).toContainText('Halden Architects');
  const view = page.getByRole('group', { name: 'View' });
  await view.getByRole('button', { name: 'List' }).click();
  await expect(page.getByRole('row', { name: /Northwind Coffee/ })).toContainText('3 open comments');
  await shot('sites-list');
  // The open comments are a link to them, and so is the setup that is left to do.
  const row = (name: RegExp) => page.getByRole('row', { name });
  await expect(row(/Lumen Health/).getByRole('link', { name: 'Finish setup' })).toBeVisible();
  await row(/Northwind Coffee/).getByRole('link', { name: '3 open comments' }).click();
  await expect(page.getByRole('heading', { name: 'Comments', exact: true })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Open comment/ })).toHaveCount(3);
  await page.goBack();
  await expect(page.getByRole('table')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('table')).toBeVisible();
  await view.getByRole('button', { name: 'Grid' }).click();
});

test('search, order and the filter show once they have something to do', async () => {
  const list = /\/v1\/projects(\?.*)?$/;
  /** The first `count` sites by name; the ones in `shared` as if someone else had invited this person. */
  const having = async (count: number, shared: string[] = []) => {
    await page.unroute(list);
    await page.route(list, async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      const projects = (json.projects as { name: string }[])
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, count)
        .map((p) => (shared.includes(p.name) ? { ...p, role: 'member', ownerName: 'Mia' } : p));
      await route.fulfill({ response: res, json: { ...json, projects } });
    });
  };
  const search = page.getByRole('searchbox', { name: 'Search sites' });
  const sort = page.getByRole('combobox', { name: 'Sort by' });
  const show = page.getByRole('group', { name: 'Show' });

  // One site: only its card, whatever the address says.
  await having(1);
  await page.goto(`${DASHBOARD}/projects?q=nothing&show=shared`);
  await expect(page.getByRole('article')).toHaveCount(1);
  for (const control of [search, sort, show, page.getByRole('group', { name: 'View' })]) await expect(control).toHaveCount(0);
  await shot('sites-one');

  await having(2);
  await page.goto(`${DASHBOARD}/projects?show=shared`);
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(search).toBeVisible();
  await expect(sort).toBeVisible();
  await expect(show).toHaveCount(0);
  await shot('sites-two');

  // One's own and someone else's.
  await having(3, ['Lumen Health']);
  await page.goto(`${DASHBOARD}/projects`);
  await show.getByRole('button', { name: 'Created by me' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await show.getByRole('button', { name: 'Shared with me' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  // The filter is in the address, so a reload keeps it.
  await page.reload();
  await expect(show.locator('[aria-pressed=true]')).toHaveText('Shared with me');
  await expect(card('Lumen Health')).toBeVisible();
  await shot('sites-shared-with-me');
  await page.unroute(list);
  await page.goto(`${DASHBOARD}/projects`);
  await expect(page.getByRole('article')).toHaveCount(3);
});

test('a new site takes a name and its URL address, then shows the code to paste and checks for it', async () => {
  await page.getByRole('button', { name: 'New site' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a site' });
  await expect(dialog.getByText('Step 1 of 2')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /Code snippet/ })).toBeChecked();
  await expect(dialog.getByRole('radio', { name: /Chrome extension/ })).toBeEnabled();
  await expect(dialog.getByRole('radio', { name: /Upload the site/ })).toBeEnabled();
  await page.getByLabel('Site name').fill('Fjord Travel');
  // The address is required: without it the dialog says what to enter.
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByText('Enter the address, such as acme.webflow.io')).toBeVisible();
  await page.getByLabel('URL address').fill('https://fjord-travel.webflow.io/');
  await shot('site-new');
  await dialog.getByRole('button', { name: 'Continue' }).click();

  const install = page.getByRole('dialog', { name: 'Paste the code' });
  await expect(install.getByText('Step 2 of 2')).toBeVisible();
  await expect(install.getByTestId('snippet')).toContainText('data-project=');
    await install.getByRole('button', { name: 'Check installation' }).click();
  await expect(install.getByRole('status')).toContainText('Not found yet');
  await expect(install.getByRole('link', { name: 'Open the site' })).toHaveAttribute('href', /fjord-travel\.webflow\.io/);
  await shot('site-new-code');
  await install.getByRole('button', { name: 'I’ll do it later' }).click();
  await expect(page.getByRole('heading', { name: '3 steps to the first comment' })).toBeVisible();
  await expect(page.getByTestId('hosts')).toContainText('fjord-travel.webflow.io');
  // The address is already given: the step shows it, with no field for another one.
  await expect(page.getByLabel('URL address')).toHaveCount(0);
  await shot('site-first-steps');
  // It changes in its own row, on the Installation page too.
  await page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Installation' }).click();
  await expect(page.getByRole('heading', { name: 'URL address', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Change fjord-travel.webflow.io' }).click();
  const field = page.getByLabel('URL address');
  await expect(field).toBeFocused();
  await field.fill('fjord');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await shot('site-address-edit');
  await field.press('Escape');
  await expect(page.getByTestId('hosts')).toContainText('fjord-travel.webflow.io');
  await page.getByRole('button', { name: 'Change fjord-travel.webflow.io' }).click();
  await field.fill('https://fjord.webflow.io/');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('hosts')).toHaveText(/^fjord\.webflow\.io/);
  await shot('site-address');
});

test('a new site can go without code: the popup explains how to add the extension', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('button', { name: 'New site' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a site' });
  await dialog.getByLabel('Site name').fill('Harbor Studio');
  await dialog.getByLabel('URL address').fill('harbor-studio.webflow.io');
  await dialog.getByRole('radio', { name: /Chrome extension/ }).click();
  await shot('site-new-extension');
  await dialog.getByRole('button', { name: 'Continue' }).click();

  const setup = page.getByRole('dialog', { name: 'Turn on the extension' });
  await expect(setup.getByText('Step 2 of 2')).toBeVisible();
  await expect(setup.getByRole('link', { name: 'Download extension' })).toHaveAttribute('href', /bitmorepop-extension\.zip$/);
  await expect(setup.getByText('chrome://extensions')).toBeVisible();
  expect(await withoutHand(page)).toEqual([]);
  await shot('site-extension-add');
  await setup.getByRole('button', { name: 'I’ll do it later' }).click();

  // The first steps go on with the way that was chosen, and the other one is a click away.
  await expect(page.getByRole('tab', { name: 'Chrome extension' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('link', { name: 'Download extension' })).toBeVisible();
  await shot('site-extension-first-steps');
  await page.getByRole('tab', { name: 'Code snippet' }).click();
  await expect(page.getByTestId('snippet')).toBeVisible();
});

test('an old extension is offered an update, the newest one is not', async () => {
  // As the extension does it, see apps/extension/src/dashboard.ts.
  const has = (version: string) => page.evaluate((v) => void (document.documentElement.dataset.stagepinExtension = v), version);
  const update = page.getByRole('region', { name: 'Update the extension' });
  await has('0.2.9');
  // Only the settings speak of it: neither Installation nor the sites do.
  await page.getByRole('link', { name: 'Installation' }).click();
  await expect(page.getByText(/^The extension is in this browser/)).toBeVisible();
  await expect(update).toHaveCount(0);
  await page.getByRole('link', { name: 'All sites', exact: true }).click();
  await expect(card('Harbor Studio')).toBeVisible();
  await expect(update).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await expect(update).toContainText('You have 0.2.9.');
  expect(await withoutHand(page)).toEqual([]);
  await update.getByRole('button', { name: 'Update by hand' }).click();
  await expect(update.getByRole('link', { name: 'Download update' })).toHaveAttribute('href', /bitmorepop-extension\.zip$/);
  await shot('extension-update');
  await page.setViewportSize({ width: 320, height: 900 });
  await noSidewaysScroll();
  await page.setViewportSize({ width: 1440, height: 900 });
  const { version } = JSON.parse(readFileSync(new URL('../apps/extension/package.json', import.meta.url), 'utf8'));
  await has(version);
  await expect(update).toHaveCount(0);
});

test('inside a site the sidebar holds its sections', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Northwind Coffee' }).click();
  const nav = page.getByRole('navigation', { name: 'Site' });
  await expect(nav.getByRole('link', { name: 'Comments' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('row', { name: 'Open comment 3' })).toBeVisible();
  expect(await withoutHand(page)).toEqual([]);
  await shot('site-comments');
  // Only what is unread is counted here, and there is nothing of the kind.
  await page.getByRole('button', { name: 'Resolve comment 3' }).click();
  await expect(page.getByRole('button', { name: 'Reopen comment 3' })).toBeVisible();
  await expect(nav.getByRole('listitem').filter({ hasText: 'Comments' })).toHaveText('Comments');
  for (const [link, heading] of [
    ['Installation', 'Code snippet'],
    ['Notifications', 'New comments'],
    ['Settings', 'General'],
  ] as const) {
    await nav.getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { name: link, level: 1, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: heading, level: 2, exact: true })).toBeVisible();
    expect(await withoutHand(page)).toEqual([]);
    await shot(`site-${link.toLowerCase()}`);
  }
  await page.getByLabel('Site name').fill('Northwind Roasters');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('main')).toContainText('Northwind Roasters');
  await expect(nav).toContainText('Northwind Roasters');
  await nav.getByRole('link', { name: 'All sites' }).click();
  await expect(card('Northwind Roasters')).toContainText('2 open comments');
});

test('a site archived for lack of use says so', async () => {
  const pattern = /\/v1\/projects(\?.*)?$/;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    const site = body.projects.find((p: { name: string }) => p.name === 'Halden Architects');
    Object.assign(site, { archivedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), autoArchived: true });
    await route.fulfill({ response, json: body });
  });
  await page.goto(`${DASHBOARD}/archive`);
  await expect(card('Halden Architects')).toContainText('Archived automatically 2 days ago');
  await expect(card('Halden Architects')).toContainText(/Will be deleted after \d+ \w+ \d{4}/);
  await shot('archive-auto');
  await page.unroute(pattern);
  await page.goto(`${DASHBOARD}/projects`);
  await expect(card('Halden Architects')).toBeVisible();
});

test('a site goes to the archive and comes back', async () => {
  await page.getByRole('button', { name: 'Actions for Halden Architects' }).click();
  await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeVisible();
  expect(await withoutHand(page)).toEqual([]);
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await page.getByRole('button', { name: 'Archive site' }).click();
  await expect(card('Halden Architects')).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Archive' }).click();
  await expect(card('Halden Architects')).toContainText('Archived just now');
  await shot('archive');
  await page.getByRole('button', { name: 'Restore Halden Architects' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing archived yet' })).toBeVisible();
  // The toast about the restored site would cover the picture.
  if (process.env.SHOTS) await expect(page.getByText('is back in Sites')).toHaveCount(0);
  await shot('archive-empty');
  await page.setViewportSize({ width: 320, height: 640 });
  await noSidewaysScroll();
  await shot('archive-empty-320');
  await page.setViewportSize({ width: 1440, height: 900 });
  await nav.getByRole('link', { name: 'Sites' }).click();
  await expect(card('Halden Architects')).toBeVisible();
});

test('an archived site can be deleted for good', async () => {
  const { project } = await call('POST', '/projects', { name: 'Old Harbour', allowedHosts: ['harbour.example.com'] });
  const setArchived = (archived: boolean) => call('PATCH', `/projects/${project.id}`, { archived });
  await setArchived(true);
  await page.goto(`${DASHBOARD}/archive`);
  await page.getByRole('button', { name: 'Delete Old Harbour' }).hover();
  await expect(page.getByText('Delete forever')).toBeVisible();
  await shot('archive-delete');
  await page.getByRole('button', { name: 'Delete Old Harbour' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete Old Harbour forever?' });
  await shot('archive-delete-confirm');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(card('Old Harbour')).toBeVisible();

  // Restored in another tab meanwhile: it stays, and the dialog says why.
  await page.getByRole('button', { name: 'Delete Old Harbour' }).click();
  await setArchived(false);
  await confirm.getByRole('button', { name: 'Delete site' }).click();
  await expect(confirm).toContainText('Archive the site before you delete it');
  await setArchived(true);
  await confirm.getByRole('button', { name: 'Delete site' }).click();
  await expect(page.getByText('Old Harbour deleted')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nothing archived yet' })).toBeVisible();
  expect((await call('GET', '/projects')).projects.map((p: { id: string }) => p.id)).not.toContain(project.id);
});

test('the plan page counts what is used, settings hold the profile', async () => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Plan' }).click();
  await expect(page.getByRole('heading', { name: 'Unlimited' })).toBeVisible();
  const row = (group: string, label: string) => page.getByRole('region', { name: group }).getByText(label, { exact: true }).locator('..');
  await expect(row('Sites', 'Active sites')).toContainText('5');
  await expect(row('Files', 'Uploaded sites')).toContainText('0 KB');
  await expect(row('Files', 'Files and screenshots')).toContainText(/\d (KB|MB)/);
  await shot('plan');
  await page.setViewportSize({ width: 320, height: 640 });
  await noSidewaysScroll();
  await shot('plan-320');
  await page.setViewportSize({ width: 1440, height: 900 });
  await nav.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: 'Save profile' })).toBeDisabled();
  await page.getByLabel('Name').fill('Sam Sites');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('button', { name: `Account, ${EMAIL}` })).toContainText('Sam Sites');
  await shot('settings');
});

test('the sidebar folds and stays folded', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  const trigger = page.getByRole('button', { name: 'Toggle sidebar' }).first();
  await trigger.click();
  await page.reload();
  await expect(page.locator('[data-slot=sidebar][data-state=collapsed]')).toBeAttached();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Archive' })).toBeVisible();
  await expect(card('Northwind Roasters').locator('img')).toBeVisible();
  await shot('sidebar-folded');
  await trigger.click();
  await expect(page.locator('[data-slot=sidebar][data-state=expanded]')).toBeAttached();
});

test('on a phone the menu opens over the page', async () => {
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${DASHBOARD}/projects`);
    // Below the fold pictures wait until they are scrolled to.
    await card('Halden Architects').scrollIntoViewIfNeeded();
    await expect(card('Halden Architects').locator('img')).toBeVisible();
    await noSidewaysScroll();
    await shot(`sites-${width}`);
  }
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu.getByRole('link', { name: 'Plan' })).toBeVisible();
  await expect.poll(async () => (await menu.boundingBox())!.x).toBe(0);
  await shot('menu-375');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Northwind Roasters' }).click();
  await expect(page.getByRole('row', { name: 'Open comment 1' })).toBeVisible();
  await noSidewaysScroll();
  await shot('site-375');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await menu.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'General' })).toBeVisible();
  await expect(menu).toHaveCount(0);
  await noSidewaysScroll();
});
