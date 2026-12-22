import { BRAND } from '@stagepin/shared/brand';
import { COMMENT_LINKS_LABEL, PROJECT_LINK_LABEL, sitesMatchUrl, type ProjectDTO } from '@stagepin/shared/schemas';
import { decryptText, encryptText, isoIn, nowIso, randomToken, sha256Hex } from './crypto';
import type { Env, Project } from './env';

/** Long enough for a slow staging site to load the widget. */
export const SITE_CODE_TTL_MS = 60 * 1000;

export async function tokenOfLink(env: Env, urlEnc: string | null | undefined): Promise<string | null> {
  const url = await decryptText(urlEnc, env.JWT_SECRET);
  return url ? new URL(url).searchParams.get('review') : null;
}

/** Each project's one link: the oldest that still works. One the widget once made for comment links comes last. */
async function linkTokens(env: Env, projectIds: string[]): Promise<Map<string, string>> {
  const tokens = new Map<string, string>();
  if (projectIds.length === 0) return tokens;
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT ON (project_id) project_id, url_enc FROM review_links
      WHERE project_id IN (${projectIds.map(() => '?').join(', ')}) AND revoked_at IS NULL AND url_enc IS NOT NULL
      ORDER BY project_id, label = ?, created_at, id`,
  )
    .bind(...projectIds, COMMENT_LINKS_LABEL)
    .all<{ project_id: string; url_enc: string }>();
  await Promise.all(
    results.map(async (row) => {
      const token = await tokenOfLink(env, row.url_enc);
      if (token) tokens.set(row.project_id, token);
    }),
  );
  return tokens;
}

/** The review token of the project's one link, made when it has none yet. */
export async function projectLinkToken(env: Env, project: { id: string; allowedHosts: string[] }, userId: string): Promise<string> {
  const known = (await linkTokens(env, [project.id])).get(project.id);
  if (known) return known;
  const token = randomToken();
  const target = new URL(`https://${project.allowedHosts[0]}/`);
  target.searchParams.set('review', token);
  await env.DB.prepare('INSERT INTO review_links (id, project_id, token_hash, label, created_by, url_enc) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), project.id, await sha256Hex(token), PROJECT_LINK_LABEL, userId, await encryptText(target.toString(), env.JWT_SECRET))
    .run();
  // Two requests at once may both make one: both go by the older.
  return (await linkTokens(env, [project.id])).get(project.id) ?? token;
}

/** Adds the link to what the dashboard shows, for "Open site" and Share. */
export async function withLinks(env: Env, projects: ProjectDTO[], userId: string): Promise<ProjectDTO[]> {
  const open = (p: ProjectDTO) => !p.archivedAt && p.allowedHosts.length > 0;
  const known = await linkTokens(env, projects.filter(open).map((p) => p.id));
  return Promise.all(
    projects.map(async (p) => ({ ...p, linkToken: open(p) ? (known.get(p.id) ?? (await projectLinkToken(env, p, userId))) : null })),
  );
}

/**
 * Where a link leads: the page asked for when it is on the site, else the page the link was
 * made for, else the site's first address. Never anywhere but the project's own sites.
 */
export async function linkTarget(env: Env, project: Project, urlEnc: string | null, to: string | undefined): Promise<URL | null> {
  const made = await decryptText(urlEnc, env.JWT_SECRET);
  const [first] = project.allowedHosts;
  for (const candidate of [to, made, first && `https://${first}/`]) {
    if (!candidate || !URL.canParse(candidate)) continue;
    const url = new URL(candidate);
    if (!/^https?:$/.test(url.protocol) || !sitesMatchUrl(project.allowedHosts, url)) continue;
    url.username = url.password = '';
    url.searchParams.delete('review');
    url.searchParams.delete(BRAND.slug);
    return url;
  }
  return null;
}

/** A code that signs the member in to the widget on that host, once. */
export async function issueSiteCode(env: Env, userId: string, projectId: string, host: string): Promise<string> {
  const code = randomToken();
  await env.DB.prepare('INSERT INTO site_codes (code_hash, user_id, project_id, host, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256Hex(code), userId, projectId, host, isoIn(SITE_CODE_TTL_MS))
    .run();
  return code;
}

/** Uses a code up and returns whose it was; null when it is unknown, used, late or for another site. */
export async function takeSiteCode(env: Env, code: string, projectId: string, host: string): Promise<string | null> {
  const row = await env.DB.prepare(
    'DELETE FROM site_codes WHERE code_hash = ? AND project_id = ? AND host = ? AND expires_at > ? RETURNING user_id',
  )
    .bind(await sha256Hex(code), projectId, host, nowIso())
    .first<{ user_id: string }>();
  return row?.user_id ?? null;
}
