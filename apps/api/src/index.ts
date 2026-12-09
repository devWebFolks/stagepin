import { Hono, type MiddlewareHandler } from 'hono';
import type { AppEnv, Env } from './env';
import { runRetention } from './retention';
import { ApiFailure, errorBody } from './errors';
import { dashboardOrigin, setCors } from './http';
import { isHostKnown, originHost } from './projects';
import { authRoutes } from './routes/auth';
import { dashboardRoutes } from './routes/dashboard';
import { widgetRoutes } from './routes/widget';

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
  c.header('Access-Control-Max-Age', '600');
  return c.body(null, 204);
});

app.use('/auth/*', dashboardOnly);
app.use('/projects', dashboardOnly);
app.use('/projects/*', dashboardOnly);
app.use('/widget/member-token', dashboardOnly);

app.route('/', authRoutes);
app.route('/', dashboardRoutes);
app.route('/', widgetRoutes);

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
  // D1 rejects queries once the free daily quota is used up.
  if (/quota|limit (?:exceeded|reached)|exceeded.*(?:rows|limit)/i.test(String(err.message))) {
    return c.json(errorBody('quota_exceeded', 'Comments are temporarily unavailable'), 503, headers);
  }
  console.error(err);
  return c.json({ error: { code: 'internal', message: 'Internal error' } }, 500, headers);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runRetention(env).then((r) => console.log(`[retention] threads=${r.threads} orphans=${r.orphans}`)));
  },
} satisfies ExportedHandler<Env>;
