import { BRAND } from '@stagepin/shared/brand';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "5 minutes ago", "yesterday"; a plain date after a week. The same wording as the dashboard. */
export function relativeTime(iso: string): string {
  const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'just now';
  if (abs < 3600) return RELATIVE.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return RELATIVE.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86_400) return RELATIVE.format(Math.round(seconds / 86_400), 'day');
  return DAY.format(new Date(iso));
}

/** "11 Dec 2026, 15:36", for tooltips. */
export function exactTime(iso: string): string {
  const date = new Date(iso);
  return `${DAY.format(date)}, ${TIME.format(date)}`;
}

export function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'code' in err && 'message' in err && err.code !== 'network') {
    return String(err.message);
  }
  return err instanceof Error && err.message && !('code' in err) ? err.message : fallback;
}

export function currentPageUrl(): string {
  return location.origin + location.pathname + location.search;
}

export const PIN_HASH = new RegExp(`^#${BRAND.slug}-(\\d+)$`);

export function pinHash(n: number): string {
  return `#${BRAND.slug}-${n}`;
}

/** Height of the bar at the bottom in Comment mode. Keep in step with `--bar` in styles.ts. */
export const BAR_HEIGHT = 44;

/** Cmd+Enter on a Mac, Ctrl+Enter elsewhere; either works everywhere. */
export const isSendShortcut = (e: KeyboardEvent) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing && !e.repeat;
export const SEND_SHORTCUT = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ Enter' : 'Ctrl+Enter';

/** For a form around a WriteField: the shortcut sends from any of its fields. */
export function sendOnShortcut(e: KeyboardEvent & { currentTarget: HTMLElement }): void {
  if (!isSendShortcut(e)) return;
  e.preventDefault();
  e.currentTarget.querySelector<HTMLButtonElement>('.send')?.click();
}
