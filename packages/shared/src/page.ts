// How a page is named in lists. No zod, so the widget can import this without the schema library.

/** The path of a page, or `home` for the site's front page, where a lone slash says nothing. */
export const pageLabel = (path: string): string => (path === '/' ? 'home' : path);

/** One path for one page: /pricing and /pricing/ are the same. */
export const pagePathOf = (pathname: string): string => pathname.replace(/\/+$/, '') || '/';

/** Parameters that say where a visitor came from, not what the page shows. */
const TRACKING = /^(utm_\w+|gclid|fbclid|msclkid|_ga|_gl|mc_[ce]id)$/;

/** The query in a form that can be compared: in one order and without tracking parameters. */
export function pageQueryOf(search: string): string {
  const params = [...new URLSearchParams(search)].filter(([name]) => !TRACKING.test(name));
  return params.map((pair) => pair.map(encodeURIComponent).join('=')).sort().join('&');
}
