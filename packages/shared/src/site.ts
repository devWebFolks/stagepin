// Staging site addresses: "host" or "host/path". No zod, so that the extension stays small.
import { isWebUrl } from '@stagepin/shared/links';

/**
 * A staging site is a hostname (acme.webflow.io: every page of the host) or a hostname with
 * a path prefix (olexlebid.github.io/amaro-v2: that path and everything under it, while
 * olexlebid.github.io/amaro-v1 stays a different site).
 *
 * Reduces whatever people paste (https://acme.webflow.io/?x=1, acme.webflow.io:443,
 * ACME.webflow.io/, https://olexlebid.github.io/amaro-v2/index.html) to "host" or "host/path":
 * no scheme, port, query, fragment, trailing slash or index.html. Input that is not a URL is
 * returned trimmed and lower-cased, so the check below rejects it.
 */
export function normalizeHost(input: string): string {
  const raw = input.trim();
  if (!raw) return raw;
  try {
    const url = new URL(raw.includes('://') ? raw : `http://${raw}`);
    // An email is not a site: "qa@example.com" would read as example.com with a user name.
    if (!isWebUrl(url) || (!raw.includes('://') && url.username)) return raw.toLowerCase();
    const host = url.hostname.replace(/\.$/, '');
    // Path case is kept: most static hosts (GitHub Pages among them) treat paths case-sensitively.
    const path = url.pathname.replace(/\/index\.html?$/i, '').replace(/\/+$/, '');
    return host + path;
  } catch {
    return raw.toLowerCase();
  }
}

/** Addresses by host, for sites that do not open on https and its usual port. */
export type SiteOrigins = Record<string, string>;

/**
 * Picks out of what people typed the addresses with http:// or a port, which normalizeHost
 * drops. A host that comes without either (as in the saved list) keeps what was known.
 */
export function siteOrigins(typed: readonly string[], known: SiteOrigins = {}): SiteOrigins {
  const origins: SiteOrigins = {};
  for (const input of typed) {
    const raw = input.trim();
    const full = raw.includes('://');
    if (!URL.canParse(full ? raw : `http://${raw}`)) continue;
    const url = new URL(full ? raw : `http://${raw}`);
    const host = url.hostname.replace(/\.$/, '');
    if (!isWebUrl(url)) continue;
    if (full ? url.origin !== `https://${url.hostname}` : url.port !== '' && url.port !== '443') origins[host] = url.origin;
    else if (!full && known[host]) origins[host] = known[host];
  }
  return origins;
}

/** A path that ends in a page of its own (/balancer/v2.html), not in a folder. */
const PAGE_FILE = /\.(?:x?html?|php|aspx?|jsp)$/i;

/** The address a site opens on. A page gets no slash at the end: static hosts answer 404 to that. */
export function siteAddress(site: string, origins: SiteOrigins = {}): string {
  const { host, path } = splitSite(site);
  return `${origins[host] ?? `https://${host}`}${path}${PAGE_FILE.test(path) ? '' : '/'}`;
}

/** Takes the slash off a path like /balancer/v2.html/, which links made before that was known still have. */
export function withoutPageSlash(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return PAGE_FILE.test(trimmed) ? trimmed : path;
}

/** Splits a staging site entry into its host and path prefix ('' when the whole host). */
export function splitSite(site: string): { host: string; path: string } {
  const slash = site.indexOf('/');
  return slash === -1 ? { host: site, path: '' } : { host: site.slice(0, slash), path: site.slice(slash) };
}

/** True when the page is on the site: a web page on the same host and, for a path prefix, on a segment boundary. */
export function siteMatchesUrl(site: string, url: URL | string): boolean {
  let page: URL;
  try {
    page = typeof url === 'string' ? new URL(url) : url;
  } catch {
    return false;
  }
  // Any other scheme has a hostname too ("javascript://acme.com/...") but is not a page.
  if (!isWebUrl(page)) return false;
  const { host, path } = splitSite(site);
  if (page.hostname !== host) return false;
  return path === '' || page.pathname === path || page.pathname.startsWith(`${path}/`);
}

/** True when any of the sites covers the page. */
export function sitesMatchUrl(sites: readonly string[], url: URL | string): boolean {
  return sites.some((site) => siteMatchesUrl(site, url));
}

/** True when any of the sites lives on this host (any path). Used where only an Origin is known. */
export function sitesIncludeHost(sites: readonly string[], host: string): boolean {
  return sites.some((site) => splitSite(site).host === host);
}
