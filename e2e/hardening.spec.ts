import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { commentOn, DEV_EMAIL, expectPinOn, signInDashboard, widgetRoot, widgetSignIn, pickMode, showPanel, browseMode, commentMode, commentsButton } from './helpers';

// M3 acceptance on fixtures/webflow-cms: a comment on the third card's "Learn more"
// survives reordering to position five; after the section is deleted it shows as
// detached with its screenshot and no pin; two identical buttons with no distinguishing
// context resolve as detached, not as a guess.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let page: Page;
let cardPin = 0;
let buttonPin = 0;

const PAGE = '/webflow-cms/';
const learnMore = (p: Page, n: number) => p.locator(`a[href="/work/case-${n}"]`);

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await signInDashboard(member, DEV_EMAIL);
  page = await member.newPage();
  await widgetSignIn(page, PAGE);
});

test.afterAll(async () => {
  await member.close();
});

async function openCard(n: number) {
  await showPanel(page);
  return page.getByRole('article', { name: `Comment ${n}` });
}

test('a comment on the third card follows it to position five', async () => {
  cardPin = await commentOn(page, learnMore(page, 3), 'Wrong case study link', { screenshot: true });
  buttonPin = await commentOn(page, page.getByRole('button', { name: 'Subscribe' }).first(), 'Make this one bigger');

  await page.goto(`${PAGE}?order=1,2,4,5,3,6`);
  // Card 3 is now the fifth item; the pin must not stay on the slot that card 4 moved into.
  await expect(page.locator('.w-dyn-item').nth(4)).toContainText('Case study 3');
  await expectPinOn(page, page.locator(`[data-pin-number="${cardPin}"]`), learnMore(page, 3));
});

test('a 390 px viewport keeps the pin on the reordered card', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expectPinOn(page, page.locator(`[data-pin-number="${cardPin}"]`), learnMore(page, 3));
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('after the section is deleted the comment is detached, keeps its screenshot, has no pin', async () => {
  await page.goto(`${PAGE}?remove=work`);
  await expect(page.locator('.w-dyn-item')).toHaveCount(0);
  const card = await openCard(cardPin);
  await expect(card).toContainText("Can't find this spot on the page");
  // Its thread still opens, without a pin to sit next to, and keeps the screenshot.
  await card.getByRole('button', { name: `Show comment ${cardPin} on the page` }).click();
  const thread = page.getByRole('dialog', { name: `Comment ${cardPin} thread` });
  await expect(thread).toContainText("Can't find this spot on the page");
  await expect(thread.getByRole('img', { name: 'Image 1 attached to the comment' })).toBeVisible();
  await expect(page.locator(`[data-pin-number="${cardPin}"]`)).toHaveCount(0);
});

test('two identical buttons with no distinguishing context resolve as detached', async () => {
  // Before the redesign the selector still matches the first button.
  await page.goto(PAGE);
  await expectPinOn(page, page.locator(`[data-pin-number="${buttonPin}"]`), page.getByRole('button', { name: 'Subscribe' }).first());

  await page.goto(`${PAGE}?redesign=1`);
  await expect(page.locator('.button-primary')).toHaveCount(2);
  const card = await openCard(buttonPin);
  await expect(card).toContainText("Can't find this spot on the page");
  await expect(page.locator(`[data-pin-number="${buttonPin}"]`)).toHaveCount(0);
});

test('an element hidden at a breakpoint has no pin, and its card says nothing about it', async () => {
  await page.goto(PAGE);
  await page.addStyleTag({ content: '@media (max-width: 767px) { .work { display: none; } }' });
  await page.setViewportSize({ width: 390, height: 844 });
  const card = await openCard(cardPin);
  await expect(page.locator(`[data-pin-number="${cardPin}"]`)).toHaveCount(0);
  await expect(card).not.toContainText(/hidden|not found/i);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(`[data-pin-number="${cardPin}"]`)).toHaveCount(1);
});

test('clicking a card whose element is hidden goes to the nearest visible section', async () => {
  await page.goto(PAGE);
  // Like an inactive slide: the commented link is not rendered, its card still is.
  await page.addStyleTag({ content: 'a[href="/work/case-3"] { display: none; }' });
  const card = await openCard(cardPin);
  await expect(page.locator(`[data-pin-number="${cardPin}"]`)).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await card.getByRole('button', { name: `Show comment ${cardPin} on the page` }).click();
  await expect(widgetRoot(page).locator('.outline.flash')).toBeVisible();
  await expect(page.locator('.w-dyn-item', { hasText: 'Case study 3' })).toBeInViewport();
});

test('single-page navigation loads the comments of the new path', async () => {
  await page.goto('/spa/');
  const homePin = await commentOn(page, page.getByRole('button', { name: 'Start here' }), 'Home CTA copy');
  // The site's own links work outside Comment mode.
  await browseMode(page);
  await page.getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/\/spa\/about$/);
  await commentMode(page);
  await expect(page.locator(`[data-pin-number="${homePin}"]`)).toHaveCount(0);
  const aboutPin = await commentOn(page, page.getByRole('button', { name: 'Meet the team' }), 'Team photo missing');
  await expect(page.locator(`[data-pin-number="${aboutPin}"]`)).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/spa\/$/);
  // Comment mode is still on after the navigation.
  await expectPinOn(page, page.locator(`[data-pin-number="${homePin}"]`), page.getByRole('button', { name: 'Start here' }));
  await expect(page.locator(`[data-pin-number="${aboutPin}"]`)).toHaveCount(0);
});

test('keyboard: the panel traps focus and Esc returns focus to its button', async () => {
  await page.goto(PAGE);
  await pickMode(page);
  const panelButton = commentsButton(page);
  await panelButton.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('complementary', { name: 'Comments' });
  await expect(panel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: 'Close comments panel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('searchbox', { name: 'Search comments' })).toBeFocused();
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    expect(await panel.evaluate((el) => el.contains((el.getRootNode() as ShadowRoot).activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(panelButton).toBeFocused();
});

test('keyboard: the composer traps focus', async () => {
  await page.goto(PAGE);
  await pickMode(page);
  const target = page.locator('h1');
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + 10, box.y + 10);
  const composer = page.locator('.composer');
  await expect(composer.getByRole('textbox', { name: 'Comment' })).toBeFocused();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await composer.evaluate((el) => el.contains((el.getRootNode() as ShadowRoot).activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(composer).toHaveCount(0);
});

test('budget: one global, no styles in the host document', async ({ browser }) => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  // Record the page's own globals and styles before the widget script runs.
  await p.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive' && !(window as unknown as { __before?: string[] }).__before) {
        (window as unknown as { __before: string[] }).__before = Object.keys(window);
      }
    });
  });
  await p.goto(PAGE);
  await p.waitForFunction(() => '__stagepin' in window);
  const added = await p.evaluate(() => {
    const before = new Set((window as unknown as { __before: string[] }).__before);
    return Object.keys(window).filter((k) => !before.has(k) && k !== '__before');
  });
  expect(added).toEqual(['__stagepin']);
  expect(await p.locator('head style, body > style, link[rel=stylesheet]').count()).toBe(1); // the fixture's own <style>
  await ctx.close();
});
