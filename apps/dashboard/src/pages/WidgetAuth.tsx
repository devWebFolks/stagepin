import { useEffect, useState } from 'react';
import { BRAND } from '@stagepin/shared/brand';
import type { MemberTokenResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { currentPath } from '../router';
import { SignIn } from './SignIn';
import { Loader2Icon, LogOutIcon, RotateCwIcon } from 'lucide-react';
import { AuthShell } from '@/components/auth-parts';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';

// Popup opened by the widget: /widget-auth?project=<key>&origin=<origin>.
// The API checks membership and that the origin is a staging host; the token is then
// posted to that exact origin only.
type Outcome =
  | { kind: 'working' }
  | { kind: 'done'; text: string }
  | { kind: 'no-access' }
  | { kind: 'failed'; text: string };

export function WidgetAuth({ email, onSignOut }: { email: string | null; onSignOut: () => Promise<void> }) {
  const params = new URLSearchParams(location.search);
  const projectKey = params.get('project') ?? '';
  const origin = params.get('origin') ?? '';
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'working' });
  const [attempt, setAttempt] = useState(0);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!email) return;
    setOutcome({ kind: 'working' });
    if (!window.opener) {
      setOutcome({ kind: 'done', text: `You are signed in. Go back to the site and click "Sign in to ${BRAND.name}" again.` });
      return;
    }
    api<MemberTokenResponse>('POST', '/widget/member-token', { projectKey, origin })
      .then(({ token, displayName, avatarUrl }) => {
        // The profile lets the widget show the member's name and picture at once.
        (window.opener as Window).postMessage(
          { type: `${BRAND.slug}:member-token`, token, displayName, avatarUrl },
          new URL(origin).origin,
        );
        window.close();
        // Some browsers keep a popup open that a script did not open itself.
        setOutcome({ kind: 'done', text: 'You are signed in. You can close this window and go back to the site.' });
      })
      .catch((err) => {
        if (err instanceof RequestError && err.code === 'forbidden') return setOutcome({ kind: 'no-access' });
        setOutcome({
          kind: 'failed',
          text:
            err instanceof RequestError && err.code === 'host_not_allowed'
              ? 'This address is not among the staging addresses of the site. The owner can add it in Installation.'
              : 'We could not connect your account to the site. Try again.',
        });
      });
  }, [email, projectKey, origin, attempt]);

  if (!email) return <SignIn next={`${currentPath()}${location.search}`} />;

  const close = (
    <Button variant="outline" size="lg" className="h-11 text-base" onClick={() => window.close()}>
      Close window
    </Button>
  );

  if (outcome.kind === 'no-access') {
    return (
      <AuthShell
        title="No access to this site"
        description={
          <>
            <span className="font-medium break-all text-foreground">{email}</span> is not on the site's team. Ask someone on the
            team to invite you, or use the account that has access.
          </>
        }
      >
        <Button
          size="lg"
          className="h-11 text-base"
          disabled={leaving}
          onClick={async () => {
            setLeaving(true);
            await onSignOut();
            setLeaving(false);
          }}
        >
          {leaving ? <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" /> : <LogOutIcon data-icon="inline-start" />}
          Use another account
        </Button>
        {close}
      </AuthShell>
    );
  }

  if (outcome.kind === 'failed') {
    return (
      <AuthShell title="Sign-in did not finish" description={outcome.text}>
        <Button size="lg" className="h-11 text-base" onClick={() => setAttempt((n) => n + 1)}>
          <RotateCwIcon data-icon="inline-start" />
          Try again
        </Button>
        {close}
      </AuthShell>
    );
  }

  if (outcome.kind === 'done') {
    return (
      <AuthShell title="You are signed in" description={outcome.text}>
        {close}
      </AuthShell>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo />
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Signing you in…
      </p>
    </div>
  );
}
