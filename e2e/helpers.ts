import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

export const API = 'http://localhost:8787';
export const DASHBOARD = 'http://localhost:5173';
export const STAGING = 'http://localhost:5174';
export const PROJECT_KEY = 'proj_dev0000000000001';
export const DEV_EMAIL = 'dev@stagepin.local';

const MAIL_LOG = fileURLToPath(new URL('../apps/api/.test/mail-8787.log', import.meta.url));

/** Latest magic link sent to an email, from the development mail log. */
export async function magicLinkFor(email: string): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const lines = readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`to=${email} `));
    const link = lines.at(-1)?.match(/link=(\S+)/)?.[1];
    if (link) return link;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No magic link for ${email}`);
}

/** Opens the link from the latest sign-in email. A browser that did not ask for it has to click. */
export async function openMagicLink(page: Page, email: string): Promise<void> {
  await page.goto(await magicLinkFor(email));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Latest six-digit code sent to an email, for signing in or for commenting as a guest, from the development mail log. */
export async function loginCodeFor(email: string): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const lines = readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`to=${email} `));
    const code = lines.at(-1)?.match(/code=(\d{6})/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No sign-in code for ${email}`);
}

export async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** The pin is a bubble whose bottom-left tip marks the spot: the tip must sit inside the target's box. */
export async function expectPinOn(page: Page, pin: Locator, target: Locator) {
  await expect(pin).toBeVisible();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const pinBox = (await center(pin)).box;
  // One pixel inside the corner, so a tip exactly on the target's edge still counts.
  const p = { x: pinBox.x + 1, y: pinBox.y + pinBox.height - 1 };
  const { box } = await center(target);
  expect(p.x).toBeGreaterThanOrEqual(box.x);
  expect(p.x).toBeLessThanOrEqual(box.x + box.width);
  expect(p.y).toBeGreaterThanOrEqual(box.y);
  expect(p.y).toBeLessThanOrEqual(box.y + box.height);
}

export const widgetRoot = (page: Page) => page.locator('stagepin-root');

const SESSION_KEY = 'stagepin:dashboard-session';
/** Session tokens kept between spec files, so one email does not run into the per-email magic-link limit. */
const sessionFile = (email: string) => fileURLToPath(new URL(`../apps/api/.test/e2e-session-${email}.txt`, import.meta.url));

async function cachedSession(context: BrowserContext, email: string): Promise<string | null> {
  let token: string;
  try {
    token = readFileSync(sessionFile(email), 'utf8').trim();
  } catch {
    return null;
  }
  // The API starts with a fresh database on every run, so an older token is checked first.
  const me = await context.request.get(`${API}/v1/auth/me`, { headers: { Origin: DASHBOARD, Authorization: `Bearer ${token}` } });
  return me.ok() && (await me.json()).user?.email === email ? token : null;
}

/**
 * Signs a browser context in to the dashboard through the magic link, or with a session
 * this email already got earlier in the run. `ip` lets a spec sign people in from its own
 * address, away from the shared per-IP limit.
 */
export async function signInDashboard(context: BrowserContext, email: string, ip?: string): Promise<void> {
  const page = await context.newPage();
  const cached = await cachedSession(context, email);
  if (cached) {
    // Stored before the app's own scripts run, so its first /auth/me already uses it.
    await page.addInitScript(([key, token]) => localStorage.setItem(key!, token!), [SESSION_KEY, cached]);
    await page.goto(`${DASHBOARD}/projects`);
    await expect(page.getByRole('heading', { name: 'Sites', exact: true })).toBeVisible();
    await page.close();
    return;
  }
  const headers: Record<string, string> = { Origin: DASHBOARD, ...(ip ? { 'CF-Connecting-IP': ip } : {}) };
  const res = await page.request.post(`${API}/v1/auth/magic-link`, { headers, data: { email } });
  expect(res.status()).toBe(200);
  await openMagicLink(page, email);
  await expect(page.getByRole('heading', { name: 'Sites', exact: true })).toBeVisible();
  const token = await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY);
  if (token) writeFileSync(sessionFile(email), token);
  await page.close();
}

/** The dashboard session token the context stored after signing in. */
export async function dashboardSession(context: BrowserContext): Promise<string> {
  const page = await context.newPage();
  await page.goto(`${DASHBOARD}/projects`);
  const token = await page.evaluate((key) => localStorage.getItem(key), SESSION_KEY);
  await page.close();
  if (!token) throw new Error('not signed in to the dashboard');
  return token;
}

/** Creates a review link through the API with the context's dashboard session. */
export async function createReviewLink(context: BrowserContext, targetPath = '/plain/'): Promise<string> {
  const headers = { Origin: DASHBOARD, Authorization: `Bearer ${await dashboardSession(context)}` };
  const projects = await (await context.request.get(`${API}/v1/projects`, { headers })).json();
  const project = projects.projects.find((p: { publicKey: string }) => p.publicKey === PROJECT_KEY);
  const res = await context.request.post(`${API}/v1/projects/${project.id}/review-links`, {
    headers,
    data: { label: 'e2e', targetUrl: `${STAGING}${targetPath}` },
  });
  return (await res.json()).url as string;
}

/**
 * Deletes every comment on the fixture site. Specs share one database, and pins that earlier
 * ones left on the same buttons catch the taps and hovers meant for the page.
 */
export async function clearComments(context: BrowserContext): Promise<void> {
  const headers = { Origin: DASHBOARD, Authorization: `Bearer ${await dashboardSession(context)}` };
  const { projects } = await (await context.request.get(`${API}/v1/projects`, { headers })).json();
  const { id } = projects.find((p: { publicKey: string }) => p.publicKey === PROJECT_KEY);
  const { comments } = await (await context.request.get(`${API}/v1/projects/${id}/comments`, { headers })).json();
  if (comments.length === 0) return;
  const ids = comments.map((c: { id: string }) => c.id);
  const res = await context.request.post(`${API}/v1/projects/${id}/comments/delete`, { headers, data: { ids } });
  expect(res.ok()).toBe(true);
}

/** Turns a review link off. The dashboard has no button for it, the API does. */
export async function revokeReviewLink(context: BrowserContext, url: string): Promise<void> {
  const headers = { Origin: DASHBOARD, Authorization: `Bearer ${await dashboardSession(context)}` };
  const token = new URL(url).searchParams.get('review')!;
  const { projects } = await (await context.request.get(`${API}/v1/projects`, { headers })).json();
  const { id } = projects.find((p: { publicKey: string }) => p.publicKey === PROJECT_KEY);
  const { links } = await (await context.request.get(`${API}/v1/projects/${id}/review-links`, { headers })).json();
  const link = links.find((l: { url: string | null }) => l.url?.includes(token));
  const res = await context.request.patch(`${API}/v1/projects/${id}/review-links/${link.id}`, { headers, data: { revoked: true } });
  expect(res.ok()).toBe(true);
}

/** Signs a member in to the widget through the dashboard popup on the given page. */
export async function widgetSignIn(page: Page, path = '/plain/'): Promise<void> {
  await page.goto(`${path}?stagepin=signin`);
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Sign in to Stagepin' }).click();
  await (await popup).waitForEvent('close');
  await expect(modeSwitch(page)).toBeVisible();
}

export const modeSwitch = (page: Page) => page.getByRole('toolbar', { name: 'Review' }).getByRole('switch', { name: 'Comment mode' });
export const commentsButton = (page: Page) => page.getByRole('button', { name: /^Comments(, some unread)?$/ });
const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Comments' });

/** Turns Comment mode on if it is off: the bar appears along the bottom. */
export async function commentMode(page: Page): Promise<void> {
  const toggle = modeSwitch(page);
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
}

/**
 * A client's first time in Comment mode: the switch asks for a name and an email, and for the
 * emailed code when the email was already used in another browser.
 */
export async function joinAsGuest(page: Page, name: string, email: string): Promise<void> {
  await modeSwitch(page).click();
  const join = page.getByRole('dialog', { name: 'Continue as guest' });
  await join.getByLabel('Your name').fill(name);
  await join.getByLabel('Email').fill(email);
  await join.getByRole('button', { name: 'Continue' }).click();
  await expect(join).toHaveCount(0);
  const check = page.getByRole('dialog', { name: 'Check your email' });
  await expect(check.or(page.locator('[role=switch][aria-checked=true]'))).toBeVisible();
  if (await check.isVisible()) {
    await check.getByLabel('Code').fill(await loginCodeFor(email));
    await check.getByRole('button', { name: 'Continue' }).click();
  }
  await expect(modeSwitch(page)).toHaveAttribute('aria-checked', 'true');
}

/** Turns Comment mode off: the page is clean and its own links work again. */
export async function browseMode(page: Page): Promise<void> {
  const toggle = modeSwitch(page);
  if ((await toggle.getAttribute('aria-checked')) === 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
}

/** Comment mode with the sidebar open. */
export async function showPanel(page: Page): Promise<void> {
  await commentMode(page);
  if (!(await sidebar(page).isVisible())) await commentsButton(page).click();
  await expect(sidebar(page)).toBeVisible();
}

/** Picks an item of the sidebar's sort-and-filter menu: a choice of order, or a filter on and off. */
export async function pickFilter(page: Page, name: string): Promise<void> {
  await sidebar(page).getByRole('button', { name: /^Sort and filter/ }).click();
  const item = page.getByRole('menu', { name: 'Sort and filter' }).getByText(name, { exact: true });
  await item.click();
  await expect(item).toHaveCount(0);
}

/** A tab above the sidebar's list. */
export const statusTab = (page: Page, name: 'All' | 'Open' | 'Resolved') => sidebar(page).getByRole('group', { name: 'Status' }).getByRole('button', { name });

/** Closes the sidebar. */
export async function hidePanel(page: Page): Promise<void> {
  if (await sidebar(page).isVisible()) await page.getByRole('button', { name: 'Close comments panel' }).click();
  await expect(sidebar(page)).toHaveCount(0);
}

/** Comment mode with the whole page free to click on. */
export async function pickMode(page: Page): Promise<void> {
  await commentMode(page);
  await hidePanel(page);
}

/** Number on the most recent pin. */
export async function lastPinNumber(page: Page): Promise<number> {
  const numbers = await page.locator('[data-pin-number]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-pin-number'))));
  return Math.max(...numbers);
}

/** Pastes a generated 3200 × 1800 PNG into the composer, as a clipboard paste would. */
export async function pasteScreenshot(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: 'Comment' }).evaluate(async (textarea) => {
    const canvas = document.createElement('canvas');
    canvas.width = 3200;
    canvas.height = 1800;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
    textarea.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, composed: true }));
  });
}

/** Comment mode, click the target, write, optionally paste a screenshot, post. Returns the number. */
export async function commentOn(page: Page, target: Locator, body: string, opts: { screenshot?: boolean } = {}): Promise<number> {
  await pickMode(page);
  await target.scrollIntoViewIfNeeded();
  const { x, y } = await center(target);
  await page.mouse.click(x, y);
  await page.getByRole('textbox', { name: 'Comment' }).fill(body);
  if (opts.screenshot) {
    await pasteScreenshot(page);
    await expect(page.getByRole('img', { name: 'Image 1 to attach' })).toBeVisible();
  }
  const created = page.waitForResponse((r) => r.url().startsWith(`${API}/v1/comments`) && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Post' }).click();
  const number = (await (await created).json()).comment.number as number;
  return number;
}

/** Opens the sidebar if needed, clicks the comment's card and returns its thread popover. */
export async function openThread(page: Page, number: number): Promise<Locator> {
  await showPanel(page);
  await page.getByRole('button', { name: `Show comment ${number} on the page` }).click();
  const thread = page.getByRole('dialog', { name: `Comment ${number} thread` });
  await expect(thread).toBeVisible();
  return thread;
}

/** Clickable things on screen, the widget's included, that do not show a hand (or a zoom) under the mouse. */
export const withoutHand = (page: Page) =>
  page.evaluate(() => {
    const clickable =
      'a[href], button, summary, select, [role=button], [role=checkbox], [role=switch], [role=tab], [role=option], [role^=menuitem], label:has(+ [role=switch])';
    const off = ':disabled, [aria-disabled=true], [data-disabled]';
    const wrong: string[] = [];
    const look = (root: Document | ShadowRoot) => {
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.shadowRoot) look(el.shadowRoot);
        if (!el.matches(clickable) || el.matches(off) || !el.checkVisibility()) continue;
        const { cursor } = getComputedStyle(el);
        if (!/^(pointer|zoom-in|zoom-out)$/.test(cursor)) wrong.push(`${cursor}: ${el.outerHTML.slice(0, 120)}`);
      }
    };
    look(document);
    return wrong;
  });
