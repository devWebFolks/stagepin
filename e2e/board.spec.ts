import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { commentOn, DASHBOARD, DEV_EMAIL, signInDashboard, widgetSignIn } from './helpers';

// The dashboard's comments as a board: one column per status, cards move between them.

let member: BrowserContext;
let dash: Page;
let number: number;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await signInDashboard(member, DEV_EMAIL);
  const site = await member.newPage();
  await widgetSignIn(site, '/plain/');
  number = await commentOn(site, site.getByRole('button', { name: 'Get started' }), 'Board: move me around', { screenshot: true });
  await site.close();
  dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
});

test.afterAll(() => member.close());

const column = (name: string) => dash.getByRole('region', { name, exact: true });
const card = (where: Page | ReturnType<typeof column> = dash) => where.getByRole('article', { name: `Open comment ${number}`, exact: true });

/** The top of a column: its middle may be off screen, and the page must not scroll under a pressed mouse. */
const AT_TOP = { targetPosition: { x: 150, y: 20 } };

test('the switch shows the board, and the choice is kept', async () => {
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click();
  await expect(card(column('Open'))).toContainText('Board: move me around');
  await expect(dash).toHaveURL(/[?&]view=board/);
  await expect(dash.getByRole('group', { name: 'Status' })).toHaveCount(0);
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await expect(card(column('Open'))).toBeVisible();
});

test('a card dragged to another column takes its status', async () => {
  await card().dragTo(column('In review'), AT_TOP);
  await expect(card(column('In review'))).toContainText('In review by dev');
  await card().dragTo(column('Resolved'), AT_TOP);
  await expect(card(column('Resolved'))).toContainText('Resolved by dev');
  // Straight back to review, and by its picture.
  await card().locator('img').first().dragTo(column('In review'), AT_TOP);
  await expect(card(column('In review'))).toContainText('In review by dev');
  await expect(card()).toHaveCount(1);
  await dash.reload();
  await expect(card(column('In review'))).toContainText('In review by dev');
  await card().dragTo(column('Open'), AT_TOP);
  await expect(card(column('Open'))).not.toContainText('In review by');
});

test('a move that cannot be saved puts the card back', async () => {
  await dash.route('**/comments', (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: {} }) : route.fallback()));
  await card().dragTo(column('Resolved'), AT_TOP);
  await expect(dash.getByRole('alert')).toBeVisible();
  await expect(card(column('Open'))).toBeVisible();
  await dash.unroute('**/comments');
});

test('the menu moves a card from the keyboard, undo brings it back, and a click opens the comment', async () => {
  await card().getByRole('button', { name: `Actions for comment ${number}` }).focus();
  await dash.keyboard.press('Enter');
  await expect(dash.getByRole('menuitem', { name: 'Move to Open' })).toHaveCount(0);
  await dash.getByRole('menuitem', { name: 'Move to Resolved' }).press('Enter');
  await expect(card(column('Resolved'))).toBeVisible();
  await expect(dash.getByRole('dialog')).toHaveCount(0); // the menu is not a click on the card
  await dash.getByRole('listitem').filter({ hasText: `Comment #${number} resolved` }).first().getByRole('button', { name: 'Undo' }).click();
  await expect(card(column('Open'))).toBeVisible();

  await card().click();
  const sheet = dash.getByRole('dialog', { name: `Comment #${number}` });
  await expect(sheet).toContainText('Board: move me around');
  await dash.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' }).click();
  await expect(dash.getByRole('group', { name: 'Status' })).toBeVisible();
  await expect(dash.getByRole('row', { name: `Open comment ${number}`, exact: true })).toBeVisible();
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click();

  await card().getByRole('button', { name: `Actions for comment ${number}` }).click();
  await dash.getByRole('menuitem', { name: 'Delete' }).click();
  await dash.getByRole('alertdialog', { name: `Delete comment #${number}?` }).getByRole('button', { name: 'Delete' }).click();
  await expect(card()).toHaveCount(0);
});
