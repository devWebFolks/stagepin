import { useEffect, useState } from 'react';

// GitHub Pages serves the dashboard under /<repo>/; Vite's base becomes BASE_URL.
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/** Path inside the dashboard, without the base path. */
export function currentPath(): string {
  const path = location.pathname;
  return BASE && path.startsWith(BASE) ? path.slice(BASE.length) || '/' : path;
}

/** Turns an app path into a URL path, adding the base. */
export function href(to: string): string {
  return `${BASE}${to}`;
}

export function navigate(to: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', href(to));
  window.dispatchEvent(new PopStateEvent('popstate'));
  if (!replace) window.scrollTo(0, 0);
}

export function usePath(): string {
  const [path, setPath] = useState(currentPath());
  useEffect(() => {
    const onPop = () => setPath(currentPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return path;
}
