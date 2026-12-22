// The one link to a site under review. No zod, so the widget can import this without the schema library.

/**
 * Goes through the dashboard, which knows who is signed in: the team lands on the site under
 * their own names, everyone else as a guest. `to` is the page to open; without it, the site's
 * first page.
 */
export function siteLink(dashboardUrl: string, reviewToken: string, to?: string): string {
  // Slashes and colons are allowed in a query, and the address reads better with them.
  const page = to ? `&to=${encodeURIComponent(to).replace(/%2F/g, '/').replace(/%3A/g, ':')}` : '';
  return `${dashboardUrl.replace(/\/+$/, '')}/?review=${reviewToken}${page}`;
}

/** Only http and https lead to a page. Checked before any stored address is opened or linked. */
export function isWebUrl(url: URL | string): boolean {
  try {
    const { protocol } = typeof url === 'string' ? new URL(url) : url;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
