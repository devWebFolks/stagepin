import { BRAND } from '@stagepin/shared/brand';

export function relativeTime(iso: string): string {
  const seconds = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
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
