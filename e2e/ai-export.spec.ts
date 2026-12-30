import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { API, commentOn, DASHBOARD, DEV_EMAIL, loginCodeFor, signInDashboard, widgetSignIn, withoutHand } from './helpers';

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

/** An agent that signs in: its server for the answer, and the address it opens in the browser. */
async function agentSignIn(url: string) {
  const answers: URL[] = [];
  const server = createServer((req, res) => {
    // The browser also asks for an icon.
    if (req.url!.startsWith('/callback')) answers.push(new URL(req.url!, 'http://localhost'));
    res.end('Back in the agent');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
  const metadata = await (await fetch(`${url}/.well-known/openid-configuration`)).json();
  const post = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
  const { client_id } = await (await fetch(metadata.registration_endpoint, { ...post, body: JSON.stringify({ client_name: 'Test Agent (mine)', redirect_uris: [redirect] }) })).json();
  const verifier = 'v'.repeat(50);
  const address = new URL(metadata.authorization_endpoint);
  address.search = new URLSearchParams({
    response_type: 'code', client_id, redirect_uri: redirect, state: 's1', resource: url,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  }).toString();
  const token = async () => {
    const form = { grant_type: 'authorization_code', code: answers.at(-1)!.searchParams.get('code')!, client_id, redirect_uri: redirect, code_verifier: verifier };
    return (await (await fetch(metadata.token_endpoint, { method: 'POST', body: new URLSearchParams(form) })).json()).access_token as string;
  };
  return { address: address.toString(), answers, token, close: () => server.close() };
}

test('an agent signs in through the browser, reads the comments and marks one as in work, until it is disconnected', async ({ browser }) => {
  const connect = async () => {
    await dash.getByRole('button', { name: 'More for AI' }).click();
    await dash.getByRole('menuitem', { name: 'Connect an AI agent' }).click();
    return dash.getByRole('dialog', { name: 'Connect an AI agent' });
  };
  let dialog = await connect();
  const panel = async (agent: string) => {
    await dialog.getByRole('tab', { name: agent }).click();
    return dialog.getByRole('tabpanel', { name: agent });
  };
  const command = async (agent: string) => (await (await panel(agent)).getByTestId('agent-command').textContent())!;
  const name = 'bitmorepop-plain-fixture';
  const url = /(\S+) && claude mcp get/.exec(await command('Claude Code'))![1]!;
  expect(url).toMatch(new RegExp(`^${API}/v1/mcp/[0-9a-f-]{36}$`));
  expect(await command('Claude Code')).toBe(`claude mcp add --transport http ${name} ${url} && claude mcp get ${name} && claude mcp login ${name}`);
  expect(await command('Codex')).toBe(`codex mcp add ${name} --url ${url}`);
  expect(await command('Antigravity')).toBe(`npx -y add-mcp@2.8.0 ${url} -g -y -a antigravity -n ${name}`);
  const link = new URL((await (await panel('Cursor')).getByText('Add to Cursor').getAttribute('href'))!);
  expect(link.searchParams.get('name')).toBe(name);
  expect(JSON.parse(atob(link.searchParams.get('config')!))).toEqual({ url });
  await expect(dialog.getByRole('list', { name: 'Connected agents' })).toHaveCount(0);

  // Cancel says so to the agent, and Allow gives it a token.
  const agent = await agentSignIn(url);
  const page = await member.newPage();
  await page.goto(agent.address);
  await expect(page.getByRole('heading', { name: 'Connect Test Agent?' })).toBeVisible();
  await expect(page.getByText('Plain fixture')).toBeVisible();
  expect(await withoutHand(page)).toEqual([]);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Back in the agent')).toBeVisible();
  expect(agent.answers.at(-1)!.searchParams.get('error')).toBe('access_denied');
  await page.goto(agent.address);
  await page.getByRole('button', { name: 'Allow' }).click();
  await expect(page.getByText('Back in the agent')).toBeVisible();
  expect(agent.answers.at(-1)!.searchParams.get('state')).toBe('s1');
  const token = await agent.token();
  await page.close();

  // Someone else signs in first, comes back to the question, and is not on the team.
  const other = await browser.newContext();
  const theirs = await other.newPage();
  await theirs.goto(agent.address);
  await theirs.getByLabel('Email').fill('agent-stranger@example.com');
  await theirs.getByRole('button', { name: 'Continue', exact: true }).click();
  await theirs.getByLabel('Sign-in code').fill(await loginCodeFor('agent-stranger@example.com'));
  await expect(theirs.getByRole('heading', { name: 'No access to this site' })).toBeVisible();
  // A changed address asks nothing.
  await theirs.goto(agent.address.replace('127.0.0.1', 'evil.example').replace('client_id=', 'client_id=x'));
  await expect(theirs.getByRole('heading', { name: 'This sign-in does not work' })).toBeVisible();
  await other.close();
  agent.close();

  const ask = (tool: string, args: object) =>
    fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
    });
  expect(await (await ask('list_open_comments', {})).text()).toContain('AI: make it bigger');
  expect((await ask('mark_in_work', { numbers: [first] })).status).toBe(200);
  await dash.reload();
  await expect(row(second)).toBeVisible();
  await expect(row(first)).toContainText('In work');

  dialog = await connect();
  const connected = dialog.getByRole('list', { name: 'Connected agents' });
  await expect(connected).toContainText('Test Agent');
  await expect(connected.getByText(/^Last used/)).toBeVisible();
  await connected.getByRole('button', { name: 'Disconnect Test Agent' }).click();
  await expect(connected).toHaveCount(0);
  expect((await ask('list_open_comments', {})).status).toBe(401);
});
