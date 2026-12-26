import { ARCHIVE_KEPT_DAYS } from '@stagepin/shared/schemas';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "11 Dec 2026". */
export function formatDay(iso: string): string {
  return DAY.format(new Date(iso));
}

/** "15:36", in the viewer's time zone. */
export function formatTime(iso: string): string {
  return TIME.format(new Date(iso));
}

/** "11 Dec 2026, 15:36", for tooltips. */
export function formatDateTime(iso: string): string {
  return `${formatDay(iso)}, ${formatTime(iso)}`;
}

/** The day an archived site is deleted: "21 Mar 2027". */
export function formatDeletionDay(archivedAt: string): string {
  return DAY.format(new Date(archivedAt).getTime() + ARCHIVE_KEPT_DAYS * 86_400_000);
}

/** "5 minutes ago", "yesterday"; a plain date once it is more than a week old. */
export function formatRelative(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'just now';
  if (abs < 3600) return RELATIVE.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return RELATIVE.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86_400) return RELATIVE.format(Math.round(seconds / 86_400), 'day');
  return formatDay(iso);
}

/** Up to two initials for an avatar, from a name or an email. */
export function initials(name: string): string {
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}
