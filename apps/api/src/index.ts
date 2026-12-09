import { Hono, type Context } from 'hono';
import {
  BootRequestSchema,
  CreateCommentSchema,
  ListCommentsQuerySchema,
  type BootResponse,
  type CreateCommentResponse,
  type ListCommentsResponse,
  type ListPagesResponse,
} from '@stagepin/shared/schemas';
import type { z } from 'zod';
import { authenticate, requireProjectAccess } from './auth';
import { insertRoot, listPageComments, listPages } from './comments';
import type { AppEnv } from './env';
import { ApiFailure, errorBody } from './errors';
import { isHostKnown, originHost, requireWidgetProject } from './projects';

const app = new Hono<AppEnv>().basePath('/v1');

function setCors(c: Context<AppEnv>, origin: string) {
  c.set('corsOrigin', origin);
  c.header('Access-Control-Allow-Origin', origin);
  c.header('Vary', 'Origin');
}

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new ApiFailure('validation', `${where}${issue?.message ?? 'Invalid request'}`);
  }
  return result.data;
}

async function readJson(c: Context<AppEnv>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ApiFailure('validation', 'Body must be JSON');
  }
}

/** Loads the project, verifies the Origin host, and opens CORS for that origin only. */
async function widgetProject(c: Context<AppEnv>, projectKey: string) {
  const origin = c.req.header('Origin');
  const project = await requireWidgetProject(c.env, projectKey, origin);
  if (origin) setCors(c, origin);
  return project;
}

// CORS preflight carries no body, so it can only check that some project lists the host.
app.options('/*', async (c) => {
  const origin = c.req.header('Origin');
  const host = originHost(origin);
  if (!origin || !host || !(await isHostKnown(c.env, host))) {
    return c.body(null, 403);
  }
  setCors(c, origin);
  c.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  c.header('Access-Control-Max-Age', '600');
  return c.body(null, 204);
});

app.post('/widget/boot', async (c) => {
  const { projectKey } = parse(BootRequestSchema, await readJson(c));
  const project = await widgetProject(c, projectKey);
  return c.json<BootResponse>({ enabled: true, projectName: project.name });
});

app.get('/comments', async (c) => {
  const query = parse(ListCommentsQuerySchema, {
    projectKey: c.req.query('projectKey'),
    path: c.req.query('path'),
  });
  const project = await widgetProject(c, query.projectKey);
  const principal = authenticate(c.env, c.req.header('Authorization'));
  await requireProjectAccess(c.env, principal, project);
  if (query.path === undefined) {
    return c.json<ListPagesResponse>({ pages: await listPages(c.env, project.id) });
  }
  return c.json<ListCommentsResponse>({ comments: await listPageComments(c.env, project.id, query.path) });
});

app.post('/comments', async (c) => {
  const input = parse(CreateCommentSchema, await readJson(c));
  const project = await widgetProject(c, input.projectKey);
  const principal = authenticate(c.env, c.req.header('Authorization'));
  const { authorName } = await requireProjectAccess(c.env, principal, project);

  const pageUrl = new URL(input.pageUrl);
  if (!project.allowedHosts.includes(pageUrl.hostname)) {
    throw new ApiFailure('host_not_allowed', 'pageUrl is not on a staging host of the project');
  }
  if (input.parentId !== undefined || input.anchor === undefined) {
    // Replies arrive with the review loop (M2).
    throw new ApiFailure('validation', 'Replies are not supported yet');
  }

  const comment = await insertRoot(c.env, {
    projectId: project.id,
    pageUrl: pageUrl.toString(),
    pagePath: pageUrl.pathname,
    authorUserId: principal.userId,
    authorName,
    body: input.body,
    anchor: input.anchor,
  });
  return c.json<CreateCommentResponse>({ comment }, 201);
});

app.notFound((c) => c.json(errorBody('validation', 'Unknown route'), 404));

app.onError((err, c) => {
  const origin = c.get('corsOrigin');
  const headers: Record<string, string> = origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
  if (err instanceof ApiFailure) {
    return c.json(errorBody(err.code, err.message), err.status as 400, headers);
  }
  console.error(err);
  return c.json({ error: { code: 'internal', message: 'Internal error' } }, 500, headers);
});

export default app;
