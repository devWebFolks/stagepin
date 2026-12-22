import { Hono } from 'hono';
import { BRAND } from '@stagepin/shared/brand';
import { OpenLinkRequestSchema, type OpenLinkResponse } from '@stagepin/shared/schemas';
import { findSession } from '../auth';
import { sha256Hex } from '../crypto';
import type { AppEnv } from '../env';
import { ApiFailure } from '../errors';
import { parse, readJson } from '../http';
import { issueSiteCode, linkTarget } from '../links';
import { canUseProject, findProjectByKey } from '../projects';

export const linkRoutes = new Hono<AppEnv>();

/**
 * The site's one link, opened in the dashboard with or without a session. Someone on the team
 * goes on with a code that signs them in; everyone else goes on as a guest, by the link itself.
 */
linkRoutes.post('/open-link', async (c) => {
  const { reviewToken, to } = parse(OpenLinkRequestSchema, await readJson(c));
  const link = await c.env.DB.prepare(
    `SELECT projects.public_key, review_links.url_enc, review_links.revoked_at
       FROM review_links JOIN projects ON projects.id = review_links.project_id WHERE review_links.token_hash = ?`,
  )
    .bind(await sha256Hex(reviewToken))
    .first<{ public_key: string; url_enc: string | null; revoked_at: string | null }>();
  // Null for an archived site as well.
  const project = link && (await findProjectByKey(c.env, link.public_key));
  const target = project && (await linkTarget(c.env, project, link.url_enc, to));
  if (!project || !target) throw new ApiFailure('link_revoked', 'This link no longer works');

  const user = await findSession(c.env, c.req.header('Authorization'));
  if (user && (await canUseProject(c.env, project, user.userId))) {
    target.searchParams.set(BRAND.slug, await issueSiteCode(c.env, user.userId, project.id, target.hostname));
  } else if (link.revoked_at) {
    throw new ApiFailure('link_revoked', 'This link no longer works');
  } else {
    target.searchParams.set('review', reviewToken);
  }
  return c.json<OpenLinkResponse>({ url: target.toString() });
});
