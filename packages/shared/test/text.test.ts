import { describe, expect, it } from 'vitest';
import { levenshtein, textSimilarity } from '../src/anchor';

describe('textSimilarity', () => {
  it('is 1 for equal text ignoring case and whitespace', () => {
    expect(textSimilarity('  Get   Started ', 'get started')).toBe(1);
  });

  it('is 1 when both texts are empty', () => {
    expect(textSimilarity('', '   ')).toBe(1);
  });

  it('is 0 when one side is empty', () => {
    expect(textSimilarity('', 'abc')).toBe(0);
  });

  it('computes a normalised Levenshtein ratio', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(textSimilarity('kitten', 'sitting')).toBeCloseTo(1 - 3 / 7);
  });
});
