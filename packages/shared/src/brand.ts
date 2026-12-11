// Single source of truth for the product name. A rename should only touch this file
// and the env-driven domains.
export const BRAND = {
  name: 'Pindrop',
  slug: 'pindrop',
  /** The slug before the rename of 2026-12-11: links already sent and browser storage use it. */
  oldSlug: 'stagepin',
} as const;

/**
 * Moves what this browser stored under the old name to the new one, so sessions and
 * preferences survive the rename. Safe to call on every start.
 */
export function adoptOldStorage(storage: () => StorageLike): void {
  try {
    const store = storage();
    const old = `${BRAND.oldSlug}:`;
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
    for (const key of keys) {
      if (!key?.startsWith(old)) continue;
      const next = `${BRAND.slug}:${key.slice(old.length)}`;
      const value = store.getItem(key);
      if (value !== null && store.getItem(next) === null) store.setItem(next, value);
      store.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing to move.
  }
}

// Declared here because this package is compiled without the DOM types.
type StorageLike = {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
