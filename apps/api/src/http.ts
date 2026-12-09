import type { Context } from 'hono';
import type { z } from 'zod';
import { ApiFailure } from './errors';
import type { AppEnv } from './env';

export type Ctx = Context<AppEnv>;

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new ApiFailure('validation', `${where}${issue?.message ?? 'Invalid request'}`);
  }
  return result.data;
}

export async function readJson(c: Ctx): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ApiFailure('validation', 'Body must be JSON');
  }
}

export function setCors(c: Ctx, origin: string, credentials = false) {
  c.set('corsOrigin', origin);
  c.set('corsCredentials', credentials);
  c.header('Access-Control-Allow-Origin', origin);
  if (credentials) c.header('Access-Control-Allow-Credentials', 'true');
  c.header('Vary', 'Origin');
}

/** Caller IP for rate limits. Supabase and Cloudflare put it in these headers. */
export function clientIp(c: Ctx): string {
  const direct = c.req.header('CF-Connecting-IP');
  if (direct) return direct;
  const forwarded = c.req.header('X-Forwarded-For')?.split(',')[0]?.trim();
  return forwarded || 'unknown';
}

export function dashboardOrigin(c: Ctx): string {
  return new URL(c.env.DASHBOARD_URL).origin;
}

/**
 * Appends a path to a base URL, keeping the base's own path (Supabase functions live
 * under /functions/v1/<name>, GitHub Pages under /<repo>). new URL('/x', base) drops it.
 */
export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
