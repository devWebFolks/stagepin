import { expect, it } from 'vitest';
import { DEFAULT_FILTERS, isFiltered, listComments, type CommentFilters } from '../src/comment-list';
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

it('lists open comments, the newest first', () => {
  expect(list()).toEqual([4, 3, 1]);
  expect(list({ sort: 'oldest' })).toEqual([1, 3, 4]);
  expect(all.map((c) => c.number)).toEqual([1, 2, 3, 4]); // the given list keeps its order
});

it('adds resolved comments and keeps only threads this person is in', () => {
  expect(list({ resolved: true })).toEqual([4, 3, 2, 1]);
  expect(list({ mine: true })).toEqual([4, 3]);
  expect(list({ mine: true, resolved: true })).toEqual([4, 3, 2]);
});

it('finds every word in the text, replies, people, number and page', () => {
  expect(list({}, 'HEAD')).toEqual([3, 1]);
  expect(list({}, ' alex  wrong ')).toEqual([1]);
  expect(list({}, 'dana')).toEqual([3]);
  expect(list({}, '#4')).toEqual([4]);
  expect(list({}, 'home')).toEqual([3, 1]);
  expect(list({}, 'nothing like it')).toEqual([]);
});

it('tells whether anything differs from the default list', () => {
  expect(isFiltered(DEFAULT_FILTERS)).toBe(false);
  expect(isFiltered({ ...DEFAULT_FILTERS, page: false })).toBe(true);
});
