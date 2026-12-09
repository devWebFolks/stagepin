import { BRAND } from '@stagepin/shared/brand';

function storageKey(projectKey: string): string {
  return `${BRAND.slug}:session:${projectKey}`;
}

/** Stored session token for this origin, or the build-time dev token (M0 only). */
export function loadToken(projectKey: string): string | null {
  try {
    const stored = window.localStorage.getItem(storageKey(projectKey));
    if (stored) return stored;
  } catch {
    // Storage can be blocked (for example in some private modes); fall through.
  }
  return __DEV_TOKEN__ || null;
}
