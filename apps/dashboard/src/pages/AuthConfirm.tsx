import { useEffect, useRef, useState } from 'react';
import { Loader2Icon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import { NextPathSchema, type PasswordLoginResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { href, navigate } from '../router';
import { AuthShell } from '@/components/auth-parts';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { askedForCode, enter } from '@/lib/sign-in';

/**
 * Where the link in a sign-in email leads: /auth/confirm#token=…&next=…. Mail scanners open
 * links too, and the link works once, so it is used only on a click, or at once in the browser
 * that asked for the email a moment ago.
 */
export function AuthConfirm() {
  const [link] = useState(() => {
    const fragment = new URLSearchParams(location.hash.slice(1));
    const next = NextPathSchema.safeParse(fragment.get('next'));
    return { token: fragment.get('token'), next: next.success ? next.data : undefined };
  });
  const [busy, setBusy] = useState(() => askedForCode());
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const { session } = await api<PasswordLoginResponse>('POST', '/auth/verify', { token: link.token ?? '' });
      enter(session, link.next);
    } catch (err) {
      if (err instanceof RequestError && (err.code === 'unauthorized' || err.code === 'validation')) {
        const next = link.next ? `&next=${encodeURIComponent(link.next)}` : '';
        return navigate(`/sign-in?error=link_invalid${next}`, true);
      }
      setError(err instanceof RequestError && err.code === 'rate_limited' ? err.message : 'Could not sign you in. Try again.');
      setBusy(false);
    }
  };

  useEffect(() => {
    // The token does not stay in the address bar or in the history.
    history.replaceState(history.state, '', href('/auth/confirm'));
    // The link works once, and React runs effects twice in development.
    if (started.current) return;
    started.current = true;
    if (busy || !link.token) void signIn();
  }, []);

  return (
    <AuthShell title={`Sign in to ${BRAND.name}`} description="Continue in this browser with the link from your email.">
      <Button size="lg" className="h-11 text-base" disabled={busy} onClick={signIn}>
        {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Sign in
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </AuthShell>
  );
}
