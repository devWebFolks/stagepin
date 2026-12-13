import { BRAND } from '@stagepin/shared/brand';

export type Session = {
  token: string;
  kind: 'member' | 'guest';
  displayName?: string;
  /** A member's avatar path from the API, when they set one. */
  avatarUrl?: string;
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
    if (typeof parsed.avatarUrl === 'string') session.avatarUrl = parsed.avatarUrl;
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
