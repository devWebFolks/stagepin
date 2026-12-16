// A small popup inside a field closes first on Esc, before the composer or the thread around it.
let close: (() => void) | null = null;

/** Registers the open popup; returns the cleanup. */
export function onEscapeFirst(fn: () => void): () => void {
  close = fn;
  return () => {
    if (close === fn) close = null;
  };
}

/** True when a popup was open and took the key. */
export function closeOnEscape(): boolean {
  if (!close) return false;
  close();
  return true;
}
