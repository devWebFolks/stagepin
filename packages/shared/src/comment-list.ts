// What the widget's comment list shows: search, filters and order. No zod, so the widget
// can import this without the schema library.
import { pageLabel } from './page';
import type { CommentDTO } from './schemas';

export type CommentFilters = {
  sort: 'newest' | 'oldest';
  /** Resolved comments are listed together with the open ones. */
  resolved: boolean;
  /** Only threads this person wrote in or is mentioned in. */
  mine: boolean;
  /** Only comments of the page on screen; otherwise the whole site. */
  page: boolean;
};

export const DEFAULT_FILTERS: CommentFilters = { sort: 'newest', resolved: false, mine: false, page: true };

export const isFiltered = (f: CommentFilters): boolean =>
  (Object.keys(DEFAULT_FILTERS) as (keyof CommentFilters)[]).some((key) => f[key] !== DEFAULT_FILTERS[key]);

const isMine = (c: CommentDTO): boolean => [c, ...c.replies].some((m) => m.mine || m.mentions?.some((p) => p.isYou));

/** Every word has to be somewhere in the thread: its text, people, number or page. */
function matches(c: CommentDTO, words: string[]): boolean {
  const text = [`#${c.number}`, pageLabel(c.pagePath), ...[c, ...c.replies].flatMap((m) => [m.authorName, m.body])].join('\n').toLowerCase();
  return words.every((word) => text.includes(word));
}

/** `comments` are already those of the page or of the whole site, see `CommentFilters.page`. */
export function listComments(comments: CommentDTO[], filters: CommentFilters, query: string): CommentDTO[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const direction = filters.sort === 'newest' ? -1 : 1;
  return comments
    .filter((c) => (filters.resolved || c.status === 'open') && (!filters.mine || isMine(c)) && matches(c, words))
    .sort((a, b) => direction * (Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number));
}
