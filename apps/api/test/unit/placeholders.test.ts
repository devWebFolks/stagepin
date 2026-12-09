import { describe, expect, it } from 'vitest';
import { toPgPlaceholders } from '../../src/db';

describe('toPgPlaceholders', () => {
  it('numbers bare placeholders in order', () => {
    expect(toPgPlaceholders('SELECT * FROM t WHERE a = ? AND b IN (?, ?)')).toBe('SELECT * FROM t WHERE a = $1 AND b IN ($2, $3)');
  });
  it('keeps explicit numbers and continues after the highest (SQLite rule)', () => {
    expect(toPgPlaceholders('WHERE p = ? AND (id = ?2 OR parent = ?2)')).toBe('WHERE p = $1 AND (id = $2 OR parent = $2)');
    expect(toPgPlaceholders('SET a = ?1 WHERE h = ?2 AND e > ?1 AND x = ?')).toBe('SET a = $1 WHERE h = $2 AND e > $1 AND x = $3');
  });
  it('leaves question marks inside quotes alone', () => {
    expect(toPgPlaceholders(`SELECT '?' AS q, "a?b" FROM t WHERE x = ?`)).toBe(`SELECT '?' AS q, "a?b" FROM t WHERE x = $1`);
  });
});
