// The browser's storage can be blocked, also by the page's own settings: reading then finds
// nothing, and what is written lasts only as long as the page.
type Store = 'localStorage' | 'sessionStorage';

export function readStored(store: Store, key: string): string | null {
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
}

/** Null removes it. */
export function writeStored(store: Store, key: string, value: string | null): void {
  try {
    if (value === null) window[store].removeItem(key);
    else window[store].setItem(key, value);
  } catch {
    // Blocked, see above.
  }
}
