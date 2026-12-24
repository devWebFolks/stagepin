import { expect, it } from 'vitest';
import { DEFAULT_FILTERS, isFiltered, listComments, statusOf, type CommentFilters } from '../src/comment-list';
import type { CommentDTO } from '../src/schemas';

const comment = (number: number, more: Record<string, unknown> = {}) =>
  ({
    id: String(number),
    number,
    status: 'open',
    body: 'Text',
    authorName: 'Mia',
    pagePath: '/',
    mine: false,
    createdAt: `2026-12-0${number}T10:00:00.000Z`,
    replies: [],
    ...more,
  }) as unknown as CommentDTO;

const all = [
  comment(1, { body: 'Wrong headline', authorName: 'Alex' }),
  comment(2, { status: 'resolved', mine: true }),
  comment(3, { replies: [{ body: 'Fixed the Header', authorName: 'Dana', mine: true }] }),
  comment(4, { pagePath: '/pricing', mentions: [{ name: 'Me', isYou: true }] }),
];
const list = (filters: Partial<CommentFilters> = {}, query = '') => listComments(all, { ...DEFAULT_FILTERS, ...filters }, query).map((c) => c.number);

it('lists all comments, the newest first', () => {
  expect(list()).toEqual([4, 3, 2, 1]);
  expect(list({ sort: 'oldest' })).toEqual([1, 2, 3, 4]);
  expect(all.map((c) => c.number)).toEqual([1, 2, 3, 4]); // the given list keeps its order
});

it('puts the unread first, each half with the newest on top', () => {
  const some = [comment(1, { unread: true }), comment(2), comment(3, { unread: true }), comment(4)];
  const order = (justRead?: string) => listComments(some, { ...DEFAULT_FILTERS, sort: 'unread' }, '', justRead).map((c) => c.number);
  expect(order()).toEqual([3, 1, 4, 2]);
  // The thread that is being read keeps its place.
  expect(order('2')).toEqual([3, 2, 1, 4]);
  expect(isFiltered({ ...DEFAULT_FILTERS, sort: 'unread' })).toBe(true);
});

it('keeps to one status, and to threads this person is in', () => {
  expect(list({ status: 'open' })).toEqual([4, 3, 1]);
  expect(list({ status: 'resolved' })).toEqual([2]);
  expect(list({ mine: true })).toEqual([4, 3, 2]);
  expect(list({ mine: true, status: 'open' })).toEqual([4, 3]);
});

it('counts a comment in work as neither open nor resolved', () => {
  const working = comment(5, { inReview: { name: 'Dana', avatar: null, at: '2026-12-05T10:00:00.000Z' } });
  expect(statusOf(working)).toBe('work');
  const under = (status: CommentFilters['status']) => listComments([working], { ...DEFAULT_FILTERS, status }, '').length;
  expect([under('all'), under('open'), under('resolved')]).toEqual([1, 0, 0]);
});

it('finds every word in the text, replies, people, number and page', () => {
  expect(list({}, 'HEAD')).toEqual([3, 1]);
  expect(list({}, ' alex  wrong ')).toEqual([1]);
  expect(list({}, 'dana')).toEqual([3]);
  expect(list({}, '#4')).toEqual([4]);
  expect(list({}, 'home')).toEqual([3, 2, 1]);
  expect(list({}, 'nothing like it')).toEqual([]);
});

it('tells whether anything differs from the default list', () => {
  expect(isFiltered(DEFAULT_FILTERS)).toBe(false);
  expect(isFiltered({ ...DEFAULT_FILTERS, page: false })).toBe(true);
  // The tabs say themselves which one is on.
  expect(isFiltered({ ...DEFAULT_FILTERS, status: 'open' })).toBe(false);
});
