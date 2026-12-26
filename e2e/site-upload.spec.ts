import { createRequire } from 'node:module';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { commentMode, commentOn, DASHBOARD, DEV_EMAIL, signInDashboard, widgetRoot, widgetSignIn } from './helpers';

// A site that comes as a .zip: from the popup to a comment on the copy that we host.

const { zipSync, strToU8 } = createRequire(new URL('../apps/dashboard/package.json', import.meta.url))('fflate') as typeof import('../apps/dashboard/node_modules/fflate');
const zip = (files: Record<string, string>, name = 'acme.zip') => ({
  name,
  mimeType: 'application/zip',
  buffer: Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([n, b]) => [n, strToU8(b)])))),
});
const home = (title: string) => `<!doctype html><html><head><title>${title}</title><link rel="stylesheet" href="css/a.css"></head><body><h1 id="title">${title}</h1><a href="about.html">About</a></body></html>`;

let member: BrowserContext;
let page: Page;
let address: string;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
});
test.afterAll(() => member.close());

const openPopup = async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('button', { name: 'New site' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Upload the site').click();
  await expect(dialog.getByLabel('URL address')).toBeHidden();
  return dialog;
};

test('an archive that will not do is explained, and nothing is sent', async () => {
  let sent = 0;
  page.on('request', (r) => r.method() === 'POST' && /\/v1\/projects$|\/uploads/.test(r.url()) && sent++);
  const dialog = await openPopup();
  await dialog.getByLabel('Site name').fill('Broken');
  const field = dialog.getByLabel('Site archive');
  await field.setInputFiles({ name: 'site.zip', mimeType: 'application/zip', buffer: Buffer.from('no zip at all') });
  await expect(dialog.getByText(/This archive did not open/)).toBeVisible();
  await field.setInputFiles(zip({ 'setup.exe': 'MZ', 'index.php': '<?php' }));
  await expect(dialog.getByText(/There are no pages in this archive/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continue' })).toBeDisabled();
  expect(sent).toBe(0);
});

test('a .zip becomes a site with the widget, without programs and hidden files', async () => {
  const dialog = await openPopup();
  await dialog
    .getByLabel('Site archive')
    .setInputFiles(zip({ 'acme/index.html': home('Acme one'), 'acme/about.html': '<h1>About us</h1>', 'acme/css/a.css': 'h1{color:rgb(1,2,3)}', 'acme/setup.exe': 'MZ', 'acme/.env': 'SECRET=1', '../../out.js': 'x' }));
  await expect(dialog.getByText('Left out, as only web files are uploaded: setup.exe.')).toBeVisible();
  await expect(dialog.getByLabel('Site name')).toHaveValue('Acme');
  await dialog.getByLabel('Site name').fill('Acme zip');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('dialog', { name: 'The site is ready' })).toBeVisible();
  address = `http://${/online at (\S+)\. /.exec(await dialog.getByRole('status').innerText())![1]}:5175`;
  expect(address).toMatch(/^http:\/\/acme-zip-[a-v0-9]{8}\.preview\.localhost:5175$/);
  await dialog.getByRole('button', { name: 'Go to the site' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Acme zip' })).toBeVisible();

  const site = await member.newPage();
  await widgetSignIn(site, `${address}/`);
  await expect(site.locator('#title')).toHaveCSS('color', 'rgb(1, 2, 3)');
  await commentOn(site, site.locator('#title'), 'On the hosted copy');
  await expect(site.locator('[data-pin-number]')).toHaveCount(1);
  for (const path of ['/setup.exe', '/.env', '/out.js', '/acme/index.html']) expect(await site.evaluate(async (p) => (await fetch(p)).status, path), path).toBe(404);
  await site.goto(`${address}/about`);
  await expect(site.getByRole('heading', { name: 'About us' })).toBeVisible();
  await expect(widgetRoot(site)).toBeAttached();
  await site.close();
});

test('a new version keeps the address and the comments', async () => {
  await page.goto(`${DASHBOARD}/projects`);
  await page.getByRole('link', { name: 'Acme zip' }).first().click();
  await expect(page.getByText('On the hosted copy')).toBeVisible();
  await page.getByRole('link', { name: 'Installation' }).click();
  await expect(page.getByText('acme.zip')).toBeVisible();
  await page.getByLabel(/Choose a .zip/).setInputFiles(zip({ 'index.html': home('Acme two') }, 'acme-v2.zip'));
  await page.getByRole('button', { name: 'Replace the site' }).click();
  await expect(page.getByText(/The site is online at/)).toBeVisible();
  await expect(page.getByText('acme-v2.zip')).toBeVisible();

  const site = await member.newPage();
  await site.goto(`${address}/`);
  await expect(site.locator('#title')).toHaveText('Acme two');
  await commentMode(site);
  await expect(site.locator('[data-pin-number]')).toHaveCount(1);
  await site.close();
});

test('an upload that breaks off can be tried again, on the same site', async () => {
  let created = 0;
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/v1/projects') && created++);
  const dialog = await openPopup();
  await dialog.getByLabel('Site name').fill('Retried');
  await dialog.getByLabel('Site archive').setInputFiles(zip({ 'index.html': home('Retried') }));
  await page.route('**/storage/**', (route) => route.abort());
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByText(/The upload stopped/)).toBeVisible();
  await page.unroute('**/storage/**');
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('dialog', { name: 'The site is ready' })).toBeVisible();
  expect(created).toBe(1);
});
