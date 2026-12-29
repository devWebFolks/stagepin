import { expect, it, vi } from 'vitest';

// The module looks at the page as soon as it loads.
vi.stubGlobal('document', { documentElement: { dataset: {} } });
const { isOlder } = await import('../src/lib/extension');

it('compares versions number by number', () => {
  expect(isOlder('0.3.0', '0.3.1')).toBe(true);
  expect(isOlder('0.9.0', '0.10.0')).toBe(true);
  expect(isOlder('0.3', '0.3.1')).toBe(true);
  expect(isOlder('0.3.1', '0.3.1')).toBe(false);
  expect(isOlder('1.0.0', '0.9.9')).toBe(false);
});
