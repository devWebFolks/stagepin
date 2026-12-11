import { expect, test } from 'vitest';
import { adoptOldStorage, BRAND } from '../src/brand';

function memoryStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

test('what was stored under the old name moves to the new one; newer values and other keys stay', () => {
  const store = memoryStorage({
    'stagepin:session:p1': 'guest',
    'stagepin:hint-done': '1',
    'pindrop:hint-done': '0',
    'other:key': 'x',
  });
  adoptOldStorage(() => store);
  adoptOldStorage(() => store);
  expect(Object.fromEntries(store.data)).toEqual({
    [`${BRAND.slug}:session:p1`]: 'guest',
    'pindrop:hint-done': '0',
    'other:key': 'x',
  });
});

test('blocked storage is not an error', () => {
  expect(() =>
    adoptOldStorage(() => {
      throw new Error('denied');
    }),
  ).not.toThrow();
});
