// What the widget's comment list shows: search, filters and order. No zod, so the widget
// can import this without the schema library.
import { pageLabel } from './page';
import type { CommentDTO } from './schemas';

export type CommentFilters = {
  /** `unread` puts unread threads on top; within each half the newest is first. */
  sort: 'newest' | 'oldest' | 'unread';
  /** The tab above the list. A comment in work is neither open nor resolved: it is under All. */
  status: 'all' | 'open' | 'resolved';
  /** Resolved comments keep their pins on the page. */
  resolvedPins: boolean;
  /** Only threads this person wrote in or is mentioned in. */
  mine: boolean;
  /** Only comments of the page on screen; otherwise the whole site. */
  page: boolean;
};

export const DEFAULT_FILTERS: CommentFilters = { sort: 'newest', status: 'all', resolvedPins: true, mine: false, page: true };

/** Whether the menu differs from how it starts. The tabs show by themselves which one is on. */
export const isFiltered = (f: CommentFilters): boolean =>
  (['sort', 'resolvedPins', 'mine', 'page'] as const).some((key) => f[key] !== DEFAULT_FILTERS[key]);

/** What a comment is, in the words people see. */
export const statusOf = (c: Pick<CommentDTO, 'status' | 'inReview'>): 'open' | 'work' | 'resolved' => (c.inReview ? 'work' : c.status);

const isMine = (c: CommentDTO): boolean => [c, ...c.replies].some((m) => m.mine || m.mentions?.some((p) => p.isYou));

/** Every word has to be somewhere in the thread: its text, people, number or page. */
function matches(c: CommentDTO, words: string[]): boolean {
  const text = [`#${c.number}`, pageLabel(c.pagePath), ...[c, ...c.replies].flatMap((m) => [m.authorName, m.body])].join('\n').toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * `comments` are already those of the page or of the whole site, see `CommentFilters.page`.
 * `justRead` is a thread that still counts as unread for the order, see its use in the widget.
 */
export function listComments(comments: CommentDTO[], filters: CommentFilters, query: string, justRead?: string | null): CommentDTO[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const direction = filters.sort === 'oldest' ? 1 : -1;
  const onTop = (c: CommentDTO) => Number(filters.sort === 'unread' && (c.unread || c.id === justRead));
  return comments
    .filter((c) => (filters.status === 'all' || statusOf(c) === filters.status) && (!filters.mine || isMine(c)) && matches(c, words))
    .sort((a, b) => onTop(b) - onTop(a) || direction * (Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number));
}
