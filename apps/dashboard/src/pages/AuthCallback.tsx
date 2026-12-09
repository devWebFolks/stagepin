import { NextPathSchema } from '@stagepin/shared/schemas';
import { setSession } from '../api';
import { navigate } from '../router';

/**
 * The API redirects a verified magic link to /auth/callback#session=…&next=…. The token
 * is stored and the fragment removed from the address bar and history straight away.
 */
export function takeSessionFromFragment(): void {
  if (!location.hash.includes('session=')) return;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const session = fragment.get('session');
  const next = NextPathSchema.safeParse(fragment.get('next'));
  if (session) setSession(session);
  navigate(next.success ? next.data : '/', true);
}

export function AuthCallback({ loading }: { loading: boolean }) {
  return <p className="muted pad">{loading ? 'Loading…' : 'Signing you in…'}</p>;
}
