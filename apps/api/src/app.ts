import { Hono, type MiddlewareHandler } from 'hono';
import { etag, RETAINED_304_HEADERS } from 'hono/etag';
import type { HostedSiteResponse } from '@stagepin/shared/site-pack';
import type { AppEnv } from './env';
import { sha256Hex } from './crypto';
import { runDigest } from './digest';
import { decodeDataUrl } from './profile';
import { archiveUnused, deleteArchived } from './auto-archive';
import { runRetention } from './retention';
import { ApiFailure, errorBody } from './errors';
import { dashboardOrigin, setCors } from './http';
import { isHostKnown, originHost } from './projects';
import { agentRoutes } from './routes/agent';
import { authRoutes } from './routes/auth';
import { googleRoutes } from './routes/google';
import { dashboardRoutes } from './routes/dashboard';
import { linkRoutes } from './routes/links';
import { teamRoutes } from './routes/team';
import { widgetRoutes } from './routes/widget';
import { hostedSite } from './site-uploads';

const app = new Hono<AppEnv>().basePath('/v1');

/**
 * Dashboard routes accept only the dashboard origin, with credentials. Requests from any
 * other origin are refused, which also blocks cross-origin cookie use.
 */
const dashboardOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const origin = c.req.header('Origin');
  if (origin) {
    if (origin !== dashboardOrigin(c)) throw new ApiFailure('forbidden', 'Origin not allowed');
    setCors(c, origin, true);
  }
  await next();
};

// CORS preflight carries no body: allow the dashboard, or any host some project lists.
app.options('/*', async (c) => {
  const origin = c.req.header('Origin');
  if (!origin) return c.body(null, 403);
  if (origin === dashboardOrigin(c)) {
    setCors(c, origin, true);
  } else {
    const host = originHost(origin);
    if (!host || !(await isHostKnown(c.env, host))) return c.body(null, 403);
    setCors(c, origin);
  }
  c.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  // Every preflight is a function call of its own. Browsers keep the answer for up to two hours.
  c.header('Access-Control-Max-Age', '7200');
  return c.body(null, 204);
});

app.use('/auth/*', dashboardOnly);
app.use('/projects', dashboardOnly);
app.use('/usage', dashboardOnly);
app.use('/plan', dashboardOnly);
app.use('/plan/*', dashboardOnly);
app.use('/projects/*', dashboardOnly);
app.use('/widget/member-token', dashboardOnly);
app.use('/invites/*', dashboardOnly);
app.use('/open-link', dashboardOnly);

/**
 * Lists that open pages ask for again and again: an unchanged one is answered with an empty
 * 304, and the browser shows its own copy. It still asks every time, with its own token.
 */
const revalidated: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (c.req.method === 'GET' && c.res.ok) c.header('Cache-Control', 'private, no-cache');
};
const unchanged = etag({ retainedHeaders: [...RETAINED_304_HEADERS, 'access-control-allow-origin', 'access-control-allow-credentials'] });
for (const path of ['/projects', '/projects/:id/comments', '/projects/:id/comments/:commentId', '/projects/:id/team', '/comments']) {
  app.use(path, unchanged, revalidated);
}

/** Scheduled jobs are called by GitHub Actions with a shared secret. */
const cronOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const given = c.req.header('X-Cron-Secret') ?? '';
  const expected = c.env.CRON_SECRET ?? '';
  // Compare digests so the check does not leak the secret through timing.
  if (!expected || (await sha256Hex(given)) !== (await sha256Hex(expected))) {
    throw new ApiFailure('unauthorized', 'Bad cron secret');
  }
  await next();
};
app.use('/internal/*', cronOnly);

// Daily job: retention (spec section 8), the sites nobody uses any more and the ones long in the archive.
app.post('/internal/retention', async (c) => {
  const result = await runRetention(c.env);
  const archived = await archiveUnused(c.env);
  const deleted = await deleteArchived(c.env);
  console.log(`[retention] threads=${result.threads} orphans=${result.orphans} archived=${archived} deleted=${deleted}`);
  return c.json({ ...result, archived, deleted });
});

// Emails the team what guests wrote since the last run.
app.post('/internal/digest', async (c) => {
  const result = await runDigest(c.env);
  console.log(`[digest] sent=${result.sent} failed=${result.failed}`);
  return c.json(result);
});

// Avatars are public images (the URL holds a random user id and a version), served to
// <img> tags on the dashboard and on staging sites, so no origin check applies.
app.get('/avatars/:userId', async (c) => {
  const row = await c.env.DB.prepare('SELECT avatar FROM users WHERE id = ?')
    .bind(c.req.param('userId'))
    .first<{ avatar: string | null }>();
  const image = row?.avatar ? decodeDataUrl(row.avatar) : null;
  if (!image) return c.body(null, 404);
  c.header('Content-Type', image.contentType);
  // The URL changes with every new avatar, so a long cache is safe.
  c.header('Cache-Control', 'public, max-age=31536000, immutable');
  c.header('X-Content-Type-Options', 'nosniff');
  return c.body(image.bytes.buffer as ArrayBuffer);
});

// For apps/sites, which shows uploaded sites. It says no more than the site itself does to anyone who opens it.
app.get('/hosted/:host', async (c) => c.json<HostedSiteResponse>(await hostedSite(c.env, c.req.param('host'))));

app.route('/', authRoutes);
app.route('/', googleRoutes);
app.route('/', dashboardRoutes);
app.route('/', linkRoutes);
app.route('/', teamRoutes);
app.route('/', widgetRoutes);
app.route('/', agentRoutes);

app.notFound((c) => c.json(errorBody('validation', 'Unknown route'), 404));

app.onError((err, c) => {
  const origin = c.get('corsOrigin');
  const headers: Record<string, string> = {};
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers.Vary = 'Origin';
    if (c.get('corsCredentials')) headers['Access-Control-Allow-Credentials'] = 'true';
  }
  if (err instanceof ApiFailure) {
    return c.json(errorBody(err.code, err.message), err.status as 400, headers);
  }
  // Free-tier limits (connections, quota) surface as a temporary outage, not a 500.
  if (/quota|limit (?:exceeded|reached)|too many (?:connections|clients)|exceeded.*(?:rows|limit)/i.test(String(err.message))) {
    return c.json(errorBody('quota_exceeded', 'Comments are temporarily unavailable'), 503, headers);
  }
  console.error(err);
  return c.json({ error: { code: 'internal', message: 'Something went wrong on our side. Try again in a minute.' } }, 500, headers);
});

export { app };
