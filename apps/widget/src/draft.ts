import { BRAND } from '@stagepin/shared/brand';

// Text not sent yet. It lasts as long as the tab: closing the form with Esc, opening another
// page or a reload does not lose it. Images are not kept.

/** `at` is what the text is for: a page for a new comment, a comment for a reply. */
const key = (at: string) => `${BRAND.slug}:draft:${at}`;

export function loadDraft(at: string): string {
  try {
    return window.sessionStorage.getItem(key(at)) ?? '';
  } catch {
    return '';
  }
}

export function saveDraft(at: string, text: string): void {
  try {
    if (text.trim()) window.sessionStorage.setItem(key(at), text);
    else window.sessionStorage.removeItem(key(at));
  } catch {
    // Storage can be blocked; the text then lasts as long as the form.
  }
}
