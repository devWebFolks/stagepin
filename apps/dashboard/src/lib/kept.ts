import { useCallback, useState, useSyncExternalStore } from 'react';

// What the server last said, kept while the app is open. A section that was open before shows
// it at once and asks for news behind it, instead of starting with a skeleton every time.

let store = new Map<string, unknown>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function keep(path: string, value: unknown): void {
  store.set(path, value);
  tell();
}

/** It belongs to whoever was signed in. */
export function forgetKept(): void {
  store = new Map();
  tell();
}

/** The last answer of an API path, or null, and how to replace it. Everything that shows the path changes together. */
export function useKept<T>(path: string): [T | null, (next: T) => void] {
  const value = useSyncExternalStore(subscribe, () => store.get(path) as T | undefined);
  // An answer that comes after signing out is not for the next person.
  const [mine] = useState(() => store);
  const set = useCallback((next: T) => void (mine === store && keep(path, next)), [mine, path]);
  return [value ?? null, set];
}
