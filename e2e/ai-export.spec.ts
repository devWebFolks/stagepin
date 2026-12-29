import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, commentOn, DASHBOARD, DEV_EMAIL, signInDashboard, widgetSignIn, withoutHand } from './helpers';

// Handing open comments to an AI agent from the dashboard: copied, as a file, or over MCP.

test.describe.configure({ mode: 'serial' });

let member: BrowserContext;
let dash: Page;
let first = 0;
let second = 0;

test.beforeAll(async ({ browser }) => {
  member = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
  member.setDefaultTimeout(8000);
  await signInDashboard(member, DEV_EMAIL);
  const site = await member.newPage();
  await widgetSignIn(site, '/plain/');
  first = await commentOn(site, site.getByRole('button', { name: 'Get started' }), 'AI: make it bigger', { screenshot: true });
  second = await commentOn(site, site.getByRole('button', { name: 'Book a demo' }), 'AI: love it');
  await site.close();
  dash = await member.newPage();
  await dash.goto(`${DASHBOARD}/projects`);
  await dash.getByRole('link', { name: 'Plain fixture' }).click();
  await dash.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' }).click();
});

test.afterAll(async () => {
  await member.close();
});

const clipboard = () => dash.evaluate(() => navigator.clipboard.readText());
const row = (n: number) => dash.getByRole('row', { name: `Open comment ${n}`, exact: true });

test('one click copies the open comments on screen, and a selection copies only itself', async () => {
  await dash.getByRole('searchbox', { name: 'Search comments' }).fill('AI:');
  const button = dash.getByRole('group', { name: 'Open comments for AI' }).getByRole('button', { name: 'Copy for AI' });
  await button.click();
  await expect(dash.getByText('2 comments copied')).toBeVisible();
  const text = await clipboard();
  expect(text).toContain('# Website feedback: Plain fixture');
  expect(text).toContain(`### #${first}\n\n> AI: make it bigger`);
  expect(text).toContain('"Get started"');
  expect(text).toContain(`### #${second}`);

  await dash.getByRole('checkbox', { name: `Select comment ${second}` }).check();
  await dash.getByRole('toolbar', { name: 'Selected comments' }).getByRole('button', { name: 'Copy for AI' }).click();
  await expect(dash.getByText('1 comment copied')).toBeVisible();
  expect(await clipboard()).not.toContain('make it bigger');
  await dash.getByRole('button', { name: 'Clear selection' }).click();
  expect(await withoutHand(dash)).toEqual([]);
});

test('the same text downloads as a file', async () => {
  await dash.getByRole('button', { name: 'More for AI' }).click();
  const download = dash.waitForEvent('download');
  await dash.getByRole('menuitem', { name: 'Download .md' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('plain-fixture-comments.md');
  expect(readFileSync(await file.path(), 'utf8')).toContain('AI: make it bigger');
});

test('a connected agent reads the comments and marks one as in work, until it is disconnected', async () => {
  const connect = async () => {
    await dash.getByRole('button', { name: 'More for AI' }).click();
    await dash.getByRole('menuitem', { name: 'Connect an AI agent' }).click();
    return dash.getByRole('dialog', { name: 'Connect an AI agent' });
  };
  let dialog = await connect();
  const command = (await dialog.getByTestId('agent-claude').textContent())!;
  const [, url, authorization] = /^claude mcp add --transport http stagepin-plain-fixture (\S+) --header "Authorization: (.+)"$/.exec(command)!;
  expect(url).toBe(`${API}/v1/mcp`);
  // Every agent gets the same address and key, in the words of its own settings.
  const config = async (agent: string) => {
    await dialog.getByRole('tab', { name: agent }).click();
    return (await dialog.getByTestId(`agent-${agent.toLowerCase()}`).textContent())!;
  };
  const entry = async (agent: string) => JSON.parse(await config(agent)).mcpServers['stagepin-plain-fixture'];
  const headers = { Authorization: authorization };
  expect(await config('Codex')).toBe(`[mcp_servers.stagepin-plain-fixture]\nurl = "${url}"\nhttp_headers = { Authorization = "${authorization}" }`);
  expect(await entry('Cursor')).toEqual({ type: 'http', url, headers });
  expect(await entry('Antigravity')).toEqual({ serverUrl: url, headers });
  await expect(dialog.getByTestId('agent-ask')).toHaveText('Fix the open Stagepin comments for Plain fixture');
  await dash.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  const ask = (name: string, args: object) =>
    fetch(url!, {
      method: 'POST',
      headers: { Authorization: authorization!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
  expect(await (await ask('list_open_comments', {})).text()).toContain('AI: make it bigger');
  expect((await ask('mark_in_work', { numbers: [first] })).status).toBe(200);
  await dash.reload();
  await expect(row(second)).toBeVisible();
  await expect(row(first)).toContainText('In work');

  dialog = await connect();
  await expect(dialog.getByText(/^Last used/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Disconnect' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await ask('list_open_comments', {})).status).toBe(401);
});
