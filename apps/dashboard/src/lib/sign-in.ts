import { BRAND } from '@stagepin/shared/brand';
import { setSession } from '../api';
import { navigate } from '../router';

/** Stores the session and opens the app on the target page. */
export function enter(session: string, next: string | undefined) {
  setSession(session);
  // The app loads the signed-in user once on start, so reload on the target page.
  navigate(next ?? '/', true);
  location.reload();
}

const ASKED_KEY = `${BRAND.slug}:code-asked`;
/** As long as the emailed link works. */
const ASKED_MS = 15 * 60_000;

/** Remembers that this browser asked for a sign-in email, so that its link needs no extra click. */
export function rememberCodeAsked() {
  try {
    localStorage.setItem(ASKED_KEY, String(Date.now()));
  } catch {
    // Storage can be blocked; the link then asks for a click.
  }
}

export function askedForCode(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(ASKED_KEY) ?? 0) < ASKED_MS;
  } catch {
    return false;
  }
}
