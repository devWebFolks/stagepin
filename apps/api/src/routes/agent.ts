import { Hono } from 'hono';
import { z } from 'zod';
import { BRAND } from '@stagepin/shared/brand';
import { AgentAccessSchema, ExportCommentsSchema, type AgentAllowedResponse, type AgentRequestDTO, type AgentsResponse, type ExportCommentsResponse } from '@stagepin/shared/schemas';
import {
  agentUrl,
  allowAgent,
  describeRequest,
  disconnectAgent,
  listAgents,
  OAuthError,
  registerAgent,
  requireAgent,
  resourceMetadata,
  serverMetadata,
  takeToken,
  type Agent,
} from '../agent-access';
import { exportComments, type ExportSite } from '../ai-export';
import { requireSession, requireSiteSession } from '../auth';
import { listOpenThreads, listThreads, updateRootComments } from '../comments';
import type { AppEnv, Env } from '../env';
import { ApiFailure, errorBody } from '../errors';
import { parse, readJson, type Ctx } from '../http';
import { requireProjectAccess } from '../projects';

// Comments for AI agents: the text people copy from the dashboard, and an MCP server that lets
// an agent take the comments itself.

export const agentRoutes = new Hono<AppEnv>();

const session = (c: Ctx) => requireSession(c.env, c.req.header('Authorization'));
const param = (c: Ctx, name: string) => c.req.param(name) ?? '';

agentRoutes.post('/projects/:id/comments/export', async (c) => {
  const user = await session(c);
  const project = await requireProjectAccess(c.env, user, param(c, 'id'));
  const { ids } = parse(ExportCommentsSchema, await readJson(c));
  const comments = await listThreads(c.env, project.id, ids, { userId: user.userId });
  if (comments.length === 0) throw new ApiFailure('validation', 'These comments are gone');
  return c.json<ExportCommentsResponse>({ markdown: await exportComments(c.env, project, comments, 'paste'), count: comments.length });
});

// ---- Agents that signed in ----

agentRoutes.get('/projects/:id/agents', async (c) => {
  const projectId = param(c, 'id');
  const user = await requireSiteSession(c.env, c.req.header('Authorization'), projectId);
  return c.json<AgentsResponse>({ agents: await listAgents(c.env, projectId, user.userId) });
});

agentRoutes.delete('/projects/:id/agents/:agentId', async (c) => {
  const projectId = param(c, 'id');
  const user = await requireSiteSession(c.env, c.req.header('Authorization'), projectId);
  await disconnectAgent(c.env, projectId, user.userId, param(c, 'agentId'));
  return c.body(null, 204);
});

// The page the agent opens in the browser: first what it asks for, then the answer.
agentRoutes.post('/projects/:id/agents/request', async (c) => {
  const user = await session(c);
  return c.json<AgentRequestDTO>(await describeRequest(c.env, user, param(c, 'id'), parse(AgentAccessSchema, await readJson(c))));
});

agentRoutes.post('/projects/:id/agents/allow', async (c) => {
  const user = await session(c);
  return c.json<AgentAllowedResponse>({ url: await allowAgent(c.env, user, param(c, 'id'), parse(AgentAccessSchema, await readJson(c))) });
});

// ---- OAuth, as agents find it from the address of the site ----

agentRoutes.get('/mcp/:id/.well-known/oauth-protected-resource', (c) => c.json(resourceMetadata(c.env, param(c, 'id'))));
for (const name of ['openid-configuration', 'oauth-authorization-server']) {
  agentRoutes.get(`/mcp/:id/.well-known/${name}`, (c) => c.json(serverMetadata(c.env, param(c, 'id'))));
}
agentRoutes.get('/mcp/:id/jwks', (c) => c.json({ keys: [] }));

/** Answers in OAuth's own shape, which agents read. */
async function oauth(c: Ctx, status: 200 | 201, run: () => Promise<Record<string, unknown>>) {
  c.header('Cache-Control', 'no-store');
  try {
    return c.json(await run(), status);
  } catch (err) {
    if (!(err instanceof OAuthError)) throw err;
    return c.json({ error: err.code, error_description: err.message }, 400);
  }
}

agentRoutes.post('/mcp/:id/register', (c) => oauth(c, 201, async () => registerAgent(c.env, await c.req.json().catch(() => null))));
agentRoutes.post('/mcp/:id/token', (c) => oauth(c, 200, async () => takeToken(c.env, param(c, 'id'), await c.req.parseBody())));

// ---- MCP (Streamable HTTP, answers as plain JSON) ----
// Written by hand: two tools and no state need no library in the function's bundle.

/** Every request names this version and stands alone. */
const MODERN = '2026-07-28';
/** Older clients agree on a version first, with `initialize`. */
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];

const META = 'io.modelcontextprotocol';
const SERVER = { name: BRAND.slug, title: BRAND.name, version: '1.0.0' };
const CAPABILITIES = { tools: {} };
const INSTRUCTIONS = `Feedback that reviewers left on a website with ${BRAND.name}. Call list_open_comments, work through the comments in the site's code, and report what you did.`;

const PageArguments = z.object({ page: z.string().max(2000).optional() });
const MarkArguments = z.object({ numbers: z.array(z.number().int().positive()).min(1).max(200) });

const TOOLS = [
  {
    name: 'list_open_comments',
    title: 'List open comments',
    description:
      'Returns the open comments of the site as Markdown, with their replies, the element each one is about, screen size and links to screenshots, and with instructions on how to work through them. Comments that are already in work or resolved are left out.',
    inputSchema: {
      type: 'object',
      properties: { page: { type: 'string', description: 'Only comments on this page, by its path, such as /pricing. Leave out for all pages.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'mark_in_work',
    title: 'Mark comments as in work',
    description:
      'Marks open comments as in work, by their numbers, so that the team and whoever left them see that someone is on them. Call it for the comments you start to fix, after you have read them: list_open_comments leaves them out from then on. It does not resolve them: a person does that.',
    inputSchema: {
      type: 'object',
      properties: { numbers: { type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1, maxItems: 200, description: 'Comment numbers, such as [12, 15]' } },
      required: ['numbers'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

async function siteOf(env: Env, projectId: string): Promise<ExportSite> {
  const row = await env.DB.prepare('SELECT name, allowed_hosts, site_origins FROM projects WHERE id = ?')
    .bind(projectId)
    .first<{ name: string; allowed_hosts: string; site_origins: string }>();
  if (!row) throw new ApiFailure('forbidden', 'This site is gone');
  return { id: projectId, name: row.name, allowedHosts: JSON.parse(row.allowed_hosts), origins: JSON.parse(row.site_origins) };
}

async function listTool(env: Env, agent: Agent, input: unknown): Promise<string> {
  const { page } = parse(PageArguments, input);
  const all = await listOpenThreads(env, agent.projectId, { userId: agent.userId });
  // As people write it: with or without the slash at the end, `home` for the front page.
  const wanted = page && (page === 'home' ? '/' : `/${page.replace(/^\/+|\/+$/g, '')}`);
  const comments = wanted ? all.filter((c) => c.pagePath === wanted) : all;
  if (comments.length > 0) return exportComments(env, await siteOf(env, agent.projectId), comments, 'agent');
  if (all.length === 0) return 'There are no open comments.';
  return `There are no open comments on ${wanted}. Pages with open comments: ${[...new Set(all.map((c) => c.pagePath))].join(', ')}`;
}

async function markTool(env: Env, agent: Agent, input: unknown): Promise<string> {
  const { numbers } = parse(MarkArguments, input);
  const open = (await listOpenThreads(env, agent.projectId, { userId: agent.userId })).filter((c) => numbers.includes(c.number));
  await updateRootComments(env, agent.projectId, open.map((c) => c.id), agent.userId, { inReview: true });
  const skipped = [...new Set(numbers)].filter((n) => !open.some((c) => c.number === n));
  const list = (of: number[]) => of.map((n) => `#${n}`).join(', ');
  return [
    ...(open.length > 0 ? [`Marked as in work: ${list(open.map((c) => c.number))}.`] : []),
    ...(skipped.length > 0 ? [`Left as they were, because they are not open: ${list(skipped)}.`] : []),
  ].join(' ');
}

const HANDLERS: Record<string, (env: Env, agent: Agent, input: unknown) => Promise<string>> = {
  list_open_comments: listTool,
  mark_in_work: markTool,
  // Its name until the status was renamed, for agents that keep the list of tools.
  mark_in_review: markTool,
};

const MessageSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** What goes wrong in the protocol itself, by JSON-RPC and MCP codes. */
class McpError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly status: 200 | 400 | 404 = 400,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

/** Header values that are not plain ASCII come as `=?base64?…?=`. */
function headerValue(value: string | undefined): string | undefined {
  const encoded = value && /^=\?base64\?(.*)\?=$/.exec(value)?.[1];
  if (encoded === undefined || encoded === '') return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

/** The headers of a modern request repeat what its body says. */
function checkHeaders(c: Ctx, version: string, method: string, name: unknown) {
  const expected: [string, string][] = [
    ['MCP-Protocol-Version', version],
    ['Mcp-Method', method],
    ...(method === 'tools/call' && typeof name === 'string' ? ([['Mcp-Name', name]] as [string, string][]) : []),
  ];
  for (const [header, value] of expected) {
    if (headerValue(c.req.header(header)) !== value) throw new McpError(-32020, `Header mismatch: ${header} does not match the request body`);
  }
}

async function answer(c: Ctx, agent: Agent, method: string, params: Record<string, unknown>, modern: boolean): Promise<Record<string, unknown>> {
  const cached = modern ? { ttlMs: 3_600_000, cacheScope: 'public' } : {};
  switch (method) {
    case 'server/discover':
      if (!modern) break;
      return { supportedVersions: [MODERN, ...LEGACY], capabilities: CAPABILITIES, instructions: INSTRUCTIONS, _meta: { [`${META}/serverInfo`]: SERVER }, ...cached };
    case 'initialize': {
      if (modern) break;
      const asked = String(params.protocolVersion);
      return { protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0], capabilities: CAPABILITIES, serverInfo: SERVER, instructions: INSTRUCTIONS };
    }
    case 'ping':
      if (modern) break;
      return {};
    case 'tools/list':
      return { tools: TOOLS, ...cached };
    case 'tools/call': {
      const run = typeof params.name === 'string' && Object.hasOwn(HANDLERS, params.name) ? HANDLERS[params.name] : undefined;
      if (!run) throw new McpError(-32602, `Unknown tool: ${String(params.name)}`, modern ? 400 : 200);
      try {
        return { content: [{ type: 'text', text: await run(c.env, agent, params.arguments ?? {}) }], isError: false };
      } catch (err) {
        // The agent can read what is wrong with its arguments and try again.
        if (err instanceof ApiFailure) return { content: [{ type: 'text', text: err.message }], isError: true };
        throw err;
      }
    }
  }
  throw new McpError(-32601, `Method not found: ${method}`, modern ? 404 : 200);
}

/** Tells the agent where to sign in. */
function askToSignIn(c: Ctx, projectId: string, message: string) {
  const invalid = c.req.header('Authorization') ? 'error="invalid_token", ' : '';
  c.header('WWW-Authenticate', `Bearer ${invalid}resource_metadata="${agentUrl(c.env, projectId)}/.well-known/oauth-protected-resource"`);
  return c.json(errorBody('unauthorized', message), 401);
}

async function mcp(c: Ctx, projectId?: string) {
  // Agents are programs, not web pages: a browser on some site has no business here.
  if (c.req.header('Origin')) throw new ApiFailure('forbidden', 'Origin not allowed');
  let agent: Agent;
  try {
    agent = await requireAgent(c.env, c.req.header('Authorization'), projectId);
  } catch (err) {
    if (!(err instanceof ApiFailure) || projectId === undefined) throw err;
    return askToSignIn(c, projectId, err.message);
  }
  let id: string | number | undefined;
  try {
    const parsed = MessageSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) throw new McpError(-32600, 'Send one JSON-RPC request');
    const { method, params = {} } = parsed.data;
    id = parsed.data.id;
    // A notification expects no answer, and none changes anything here.
    if (id === undefined) return c.body(null, 202);

    const meta = params._meta as Record<string, unknown> | undefined;
    const version = meta?.[`${META}/protocolVersion`];
    const modern = version !== undefined || c.req.header('MCP-Protocol-Version') === MODERN;
    if (modern) {
      if (typeof version !== 'string') throw new McpError(-32602, `Missing ${META}/protocolVersion in _meta`);
      if (version !== MODERN) {
        throw new McpError(-32022, 'Unsupported protocol version', 400, { supported: [MODERN, ...LEGACY], requested: version });
      }
      checkHeaders(c, version, method, params.name);
    }
    const result = await answer(c, agent, method, params, modern);
    return c.json({ jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result } : result });
  } catch (err) {
    if (!(err instanceof McpError)) throw err;
    const error = { code: err.code, message: err.message, ...(err.data === undefined ? {} : { data: err.data }) };
    return c.json({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error }, err.status);
  }
}

agentRoutes.post('/mcp/:id', (c) => mcp(c, param(c, 'id')));
// The one address of all sites, for agents that were given a key by hand.
agentRoutes.post('/mcp', (c) => mcp(c));

// There is no stream to listen to and no session to end.
agentRoutes.on(['GET', 'DELETE'], ['/mcp', '/mcp/:id'], (c) => {
  // Some agents look with a GET whether they have to sign in.
  const projectId = c.req.param('id');
  if (projectId && !c.req.header('Authorization')) return askToSignIn(c, projectId, 'Sign in to connect the agent.');
  c.header('Allow', 'POST');
  return c.body(null, 405);
});
