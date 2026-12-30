// On-demand bundles that sit next to review.js (review-capture.js, review-heic.js, review-share.js, review-record.js).
// Each one registers a single value on window; this loads it once and returns it.

// document.currentScript is only set while review.js first runs, so read it now.
const ownSrc = (() => {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement && current.src) return current.src;
  return document.querySelector<HTMLScriptElement>('script[data-project]')?.src ?? '';
})();

const pending = new Map<string, Promise<unknown>>();

/** Loads `file` from the folder review.js came from and resolves with window[global]. */
export function loadSibling<T>(file: string, global: string): Promise<T> {
  const w = window as unknown as Record<string, unknown>;
  if (w[global]) return Promise.resolve(w[global] as T);
  let loading = pending.get(file) as Promise<T> | undefined;
  if (!loading) {
    loading = new Promise<T>((resolve, reject) => {
      const fail = () => reject(new Error(`${file} did not load`));
      if (__EXTENSION__) {
        // A script tag would run in the page's world, out of reach: the extension runs the file here.
        chrome.runtime.sendMessage({ type: 'load', file }).then(() => (w[global] ? resolve(w[global] as T) : fail()), fail);
        return;
      }
      const script = document.createElement('script');
      script.src = new URL(file, ownSrc || location.href).toString();
      script.async = true;
      script.onload = () => (w[global] ? resolve(w[global] as T) : fail());
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch((err) => {
      pending.delete(file); // allow a retry on the next attempt
      throw err;
    });
    pending.set(file, loading);
  }
  return loading;
}
