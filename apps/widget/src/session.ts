import { BRAND } from '@stagepin/shared/brand';

export type Session = {
  token: string;
  kind: 'member' | 'guest';
  displayName?: string;
  /** A guest's email: it identifies the client across browsers and devices. */
  email?: string;
  /** A member's avatar path from the API, when they set one. */
  avatarUrl?: string;
  /**
   * The review token Share and "Copy link" put into links. A member's is asked for on every
   * page view: the owner may have replaced the link since.
   */
  shareToken?: string;
};

function storageKey(projectKey: string): string {
  return `${BRAND.slug}:session:${projectKey}`;
}

/** Reads `kind` from a JWT payload without verifying it; the API verifies every request. */
export function tokenKind(token: string): Session['kind'] | null {
  try {
    const part = token.split('.')[1] ?? '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const kind = (JSON.parse(json) as { kind?: unknown }).kind;
    return kind === 'member' || kind === 'guest' ? kind : null;
  } catch {
    return null;
  }
}

export function loadSession(projectKey: string): Session | null {
  try {
    const raw = window.localStorage.getItem(storageKey(projectKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (typeof parsed.token !== 'string') return null;
    const kind = tokenKind(parsed.token);
    if (!kind) return null;
    const session: Session = { token: parsed.token, kind };
    if (typeof parsed.displayName === 'string') session.displayName = parsed.displayName;
    if (typeof parsed.email === 'string') session.email = parsed.email;
    if (typeof parsed.avatarUrl === 'string') session.avatarUrl = parsed.avatarUrl;
    if (kind === 'guest' && typeof parsed.shareToken === 'string') session.shareToken = parsed.shareToken;
    return session;
  } catch {
    return null;
  }
}

export function saveSession(projectKey: string, session: Session): void {
  try {
    window.localStorage.setItem(storageKey(projectKey), JSON.stringify(session));
  } catch {
    // Storage blocked: the session lasts for this page view only.
  }
}

export function clearSession(projectKey: string): void {
  try {
    window.localStorage.removeItem(storageKey(projectKey));
  } catch {
    // ignore
  }
}

/** The API turned the widget away: the site is archived, or its address is not on the list. */
const QUIET_MS = 60 * 60_000;
const quietKey = (projectKey: string) => `${BRAND.slug}:quiet:${projectKey}`;

/** Turned away a moment ago, so not worth asking on every page. */
export function isQuiet(projectKey: string): boolean {
  try {
    return Number(window.localStorage.getItem(quietKey(projectKey))) > Date.now();
  } catch {
    return false;
  }
}

export function setQuiet(projectKey: string, quiet: boolean): void {
  try {
    if (quiet) window.localStorage.setItem(quietKey(projectKey), String(Date.now() + QUIET_MS));
    else window.localStorage.removeItem(quietKey(projectKey));
  } catch {
    // Storage blocked: then there is no session to come back with either.
  }
}

/** A client's name and email, remembered on this browser for every project on the site. */
export type GuestProfile = { name: string; email: string };

const CLIENT_KEY = `${BRAND.slug}:client`;

export function loadGuestProfile(): GuestProfile | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CLIENT_KEY) ?? 'null') as Partial<GuestProfile> | null;
    if (!parsed || typeof parsed.name !== 'string' || typeof parsed.email !== 'string') return null;
    return { name: parsed.name, email: parsed.email };
  } catch {
    return null;
  }
}

export function saveGuestProfile(profile: GuestProfile): void {
  try {
    window.localStorage.setItem(CLIENT_KEY, JSON.stringify(profile));
  } catch {
    // Storage blocked: the client types their details again next time.
  }
}

/** Loose check before the API's own: something@domain.tld, no spaces. */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** The last member who signed in on this site, for "Continue as …" on the sign-in button. */
export type KnownMember = { name: string; avatarUrl?: string };

const MEMBER_KEY = `${BRAND.slug}:member`;

export function loadKnownMember(): KnownMember | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(MEMBER_KEY) ?? 'null') as Partial<KnownMember> | null;
    if (!parsed || typeof parsed.name !== 'string' || !parsed.name) return null;
    return typeof parsed.avatarUrl === 'string' ? { name: parsed.name, avatarUrl: parsed.avatarUrl } : { name: parsed.name };
  } catch {
    return null;
  }
}

export function saveKnownMember(member: KnownMember): void {
  try {
    window.localStorage.setItem(MEMBER_KEY, JSON.stringify(member));
  } catch {
    // Storage blocked: the button falls back to the generic label.
  }
}
