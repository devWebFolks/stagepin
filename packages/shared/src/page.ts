// How a page is named in lists. No zod, so the widget can import this without the schema library.

/** The path of a page, or `home` for the site's front page, where a lone slash says nothing. */
export const pageLabel = (path: string): string => (path === '/' ? 'home' : path);
