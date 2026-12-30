import { useSyncExternalStore } from 'react';
import { BRAND } from '@stagepin/shared/brand';
import { BASE } from '../router';

/** Built and published together with the dashboard (.github/workflows/pages.yml). */
export const EXTENSION_ZIP = `${BASE}/${BRAND.name}-extension.zip`;

/** Chrome does not open its own pages from a link on a site. The extension can, see askExtension. */
export const EXTENSIONS_PAGE = 'chrome://extensions';

/** Desktop Chrome, or a browser built on it (Edge, Brave, Arc): the only ones that take the extension. */
export const canUseExtension = /Chrome\/\d/.test(navigator.userAgent) && !/Android|Mobile/.test(navigator.userAgent);

const root = document.documentElement;

function watchMark(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(root, { attributes: true, attributeFilter: ['data-stagepin-extension'] });
  return () => observer.disconnect();
}

/** The extension's version in this browser, or null without it: it leaves it on the page (apps/extension/src/dashboard.ts). */
export const useExtensionVersion = () => useSyncExternalStore(watchMark, () => root.dataset.stagepinExtension ?? null);

/** Whether version `a` is older than `b`: "0.9.0" is older than "0.10.0". */
export function isOlder(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff) return diff < 0;
  }
  return false;
}

/** From this version on the extension does what the dashboard asks of it. */
const LISTENS_SINCE = '0.3.2';
export const listens = (version: string | null) => version !== null && !isOlder(version, LISTENS_SINCE);

/** Asks the extension in this browser to start again from its folder, or to open Chrome's page of extensions. False when nothing there answers. */
export const askExtension = (what: 'restart' | 'open-extensions') => !root.dispatchEvent(new CustomEvent('stagepin:extension', { cancelable: true, detail: what }));

export type InstallMethod = 'snippet' | 'extension';

// The way chosen for a site is remembered in this browser, so its first steps go on with the same one.
const methodKey = (siteId: string) => `${BRAND.slug}:install-method:${siteId}`;

export function readInstallMethod(siteId: string): InstallMethod {
  try {
    return localStorage.getItem(methodKey(siteId)) === 'extension' ? 'extension' : 'snippet';
  } catch {
    return 'snippet';
  }
}

export function saveInstallMethod(siteId: string, method: InstallMethod): void {
  try {
    if (method === 'extension') localStorage.setItem(methodKey(siteId), method);
    else localStorage.removeItem(methodKey(siteId));
  } catch {
    // Kept until the page is closed.
  }
}
