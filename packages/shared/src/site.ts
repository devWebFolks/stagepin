// Staging site addresses: "host" or "host/path".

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
    const host = url.hostname.replace(/\.$/, '');
    // Path case is kept: most static hosts (GitHub Pages among them) treat paths case-sensitively.
    const path = url.pathname.replace(/\/index\.html?$/i, '').replace(/\/+$/, '');
    return host + path;
  } catch {
    return raw.toLowerCase();
  }
}

/** Splits a staging site entry into its host and path prefix ('' when the whole host). */
export function splitSite(site: string): { host: string; path: string } {
  const slash = site.indexOf('/');
  return slash === -1 ? { host: site, path: '' } : { host: site.slice(0, slash), path: site.slice(slash) };
}

/** True when the page is on the site: same host and, for a path prefix, on a segment boundary. */
export function siteMatchesUrl(site: string, url: URL | string): boolean {
  let page: URL;
  try {
    page = typeof url === 'string' ? new URL(url) : url;
  } catch {
    return false;
  }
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
