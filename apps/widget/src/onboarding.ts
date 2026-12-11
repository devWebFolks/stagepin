import { BRAND } from '@stagepin/shared/brand';

// The first-run hint is shown until this browser has left a comment or turned the mode off.
const KEY = `${BRAND.slug}:hint-done`;

export function hintDone(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return true; // without storage it would come back on every page
  }
}

export function finishHint(): void {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    // ignore
  }
}
