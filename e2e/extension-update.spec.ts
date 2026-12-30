import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { DASHBOARD, DEV_EMAIL, signInDashboard } from './helpers';

// The Update button for an extension loaded from a folder. Chrome's window for choosing a folder
// cannot be driven from a test, so it is replaced; the rest is real. SHOTS=<dir> saves screenshots.

const BUILT = resolve('apps/extension/.test');
const VERSION = (JSON.parse(readFileSync(join(BUILT, '../package.json'), 'utf8')) as { version: string }).version;

async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, animations: 'disabled' });
}

/** The zip that scripts/build-site.mjs publishes next to the dashboard. */
async function publishZip(context: BrowserContext) {
  const files: Record<string, Uint8Array> = {};
  for (const entry of readdirSync(BUILT, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(BUILT, path).split(sep).join('/')] = new Uint8Array(readFileSync(path));
  }
  const body = Buffer.from(zipSync(files));
  await context.route('**/bitmorepop-extension.zip', (route) => route.fulfill({ body, contentType: 'application/zip' }));
}
const update = (page: Page) => page.getByRole('region', { name: 'Update the extension' });
const button = (page: Page) => update(page).getByRole('button', { name: 'Update', exact: true });

test('replaces the files in the right folder only, and asks for the folder once', async ({ context, page }) => {
  await signInDashboard(context, DEV_EMAIL);
  await publishZip(context);
  // Folders of the page's own private storage stand in for the ones on the disk.
  await page.addInitScript(() => {
    const w = window as unknown as { choose: string; asked: number; showDirectoryPicker: () => Promise<unknown> };
    w.asked = 0;
    w.showDirectoryPicker = async () => {
      w.asked++;
      if (w.choose === 'cancel') throw new DOMException('closed', 'AbortError');
      return (await navigator.storage.getDirectory()).getDirectoryHandle(w.choose, { create: true });
    };
  });
  // An extension from before the button: it does not answer to a restart.
  const open = async () => {
    await page.goto(`${DASHBOARD}/settings`);
    await page.evaluate(() => void (document.documentElement.dataset.stagepinExtension = '0.3.0'));
  };
  const choose = (name: string) => page.evaluate((n) => void ((window as unknown as { choose: string }).choose = n), name);
  const version = () =>
    page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('mine');
      const file = await (await dir.getFileHandle('manifest.json')).getFile();
      return (JSON.parse(await file.text()) as { version: string }).version;
    });
  await open();
  await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('mine', { create: true });
    const out = await (await dir.getFileHandle('manifest.json', { create: true })).createWritable();
    await out.write(JSON.stringify({ name: 'Stagepin', version: '0.3.0' }));
    await out.close();
  });
  await expect(update(page)).toContainText('You have 0.3.0.');
  await shot(page, 'update-idle');

  await choose('cancel');
  await button(page).click();
  await expect(button(page)).toBeEnabled();
  await choose('photos');
  await button(page).click();
  await expect(update(page)).toContainText('photos is not the folder of the extension');
  expect(await page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('photos');
    const names: string[] = [];
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    return names;
  })).toEqual([]);

  await choose('mine');
  await button(page).click();
  await expect(update(page)).toContainText('One step left.');
  expect(await version()).toBe(VERSION);
  await shot(page, 'update-reload');

  await open();
  await button(page).click();
  await expect(update(page)).toContainText('One step left.');
  expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0);
});

test('without the picker the steps by hand are there at once', async ({ context, page }) => {
  await signInDashboard(context, DEV_EMAIL);
  await page.addInitScript(() => void delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker);
  await page.goto(`${DASHBOARD}/settings`);
  await page.evaluate(() => void (document.documentElement.dataset.stagepinExtension = '0.3.0'));
  await expect(update(page).getByRole('link', { name: 'Download update' })).toHaveAttribute('href', /bitmorepop-extension\.zip$/);
  await expect(button(page)).toHaveCount(0);
});

test('the extension starts again as the new version and keeps its sites', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'stagepin-old-'));
  cpSync(BUILT, folder, { recursive: true });
  const manifest = join(folder, 'manifest.json');
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(`"${VERSION}"`, '"0.0.1"'));
  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'stagepin-ext-')), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    // Chrome runs extensions from a folder only in developer mode, which people turned on to load it.
    const settings = await context.newPage();
    await settings.goto('chrome://extensions');
    await settings.evaluate(() => {
      const { chrome } = globalThis as unknown as { chrome: { developerPrivate: { updateProfileConfiguration(c: object): Promise<void> } } };
      return chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    });
    await settings.close();

    await signInDashboard(context, DEV_EMAIL);
    await publishZip(context);
    const page = await context.newPage();
    await page.exposeFunction('readDisk', (path: string) => readFileSync(join(folder, path), 'utf8'));
    await page.exposeFunction('writeDisk', (path: string, base64: string) => {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), Buffer.from(base64, 'base64'));
    });
    await page.addInitScript(() => {
      const w = window as unknown as { readDisk(p: string): Promise<string>; writeDisk(p: string, b: string): Promise<void>; showDirectoryPicker: unknown };
      const dir = (base: string): object => ({
        getDirectoryHandle: async (name: string) => dir(`${base}${name}/`),
        getFileHandle: async (name: string) => ({
          getFile: async () => new File([await w.readDisk(base + name)], name),
          createWritable: async () => {
            let data = '';
            return {
              write: async (bytes: Uint8Array) => {
                for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192));
              },
              close: () => w.writeDisk(base + name, btoa(data)),
            };
          },
        }),
      });
      w.showDirectoryPicker = async () => dir('');
    });
    await page.goto(`${DASHBOARD}/settings`);
    await expect(update(page)).toContainText('You have 0.0.1.');
    await expect(update(page).getByRole('button', { name: 'chrome://extensions' })).toHaveCount(0);
    await button(page).click();
    await expect(page.locator('html')).toHaveAttribute('data-stagepin-extension', VERSION, { timeout: 15_000 });
    await expect(page.getByText(`Extension updated to ${VERSION}`)).toBeVisible();
    await expect(update(page)).toHaveCount(0);
    await shot(page, 'update-done');

    // This version opens Chrome's page of extensions, which no site may link to. For that, the
    // dashboard is told of a version still to come; Vite's dev server keeps the constant on the window.
    await page.evaluate((current) => {
      const { dataset } = document.documentElement;
      Object.assign(window, { __EXTENSION_VERSION__: '99.0.0' });
      delete dataset.stagepinExtension;
      setTimeout(() => void (dataset.stagepinExtension = current), 50);
    }, VERSION);
    await expect(update(page)).toContainText(`99.0.0 is available. You have ${VERSION}.`);
    await shot(page, 'update-link');
    await expect(update(page).getByRole('button', { name: 'chrome://extensions' })).toBeVisible();
    await update(page).getByRole('button', { name: 'Update by hand' }).click();
    await expect(update(page).getByRole('button', { name: 'Copy address' })).toHaveCount(0);
    await shot(page, 'update-link-by-hand');
    await update(page).getByRole('button', { name: 'Open chrome://extensions' }).click();
    await expect.poll(() => context.pages().filter((p) => p.url().startsWith('chrome://extensions')).length).toBe(1);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    const kept = await popup.evaluate(async () => {
      const { chrome } = globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<{ sites?: unknown[] }> } } } };
      return (await chrome.storage.local.get('sites')).sites?.length ?? 0;
    });
    expect(kept).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});
