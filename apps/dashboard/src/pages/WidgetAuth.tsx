import { useEffect, useState } from 'react';
import { BRAND } from '@stagepin/shared/brand';
import type { MemberTokenResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { currentPath } from '../router';
import { SignIn } from './SignIn';
import { Logo } from '@/components/logo';

// Popup opened by the widget: /widget-auth?project=<key>&origin=<origin>.
// The API checks membership and that the origin is a staging host; the token is then
// posted to that exact origin only.
export function WidgetAuth({ signedIn }: { signedIn: boolean }) {
  const params = new URLSearchParams(location.search);
  const projectKey = params.get('project') ?? '';
  const origin = params.get('origin') ?? '';
  const [message, setMessage] = useState('Signing you in…');

  useEffect(() => {
    if (!signedIn) return;
    if (!window.opener) {
      setMessage(`Signed in. Go back to the staging tab and click "Sign in to ${BRAND.name}" again.`);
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
      })
      .catch((err) => {
        setMessage(
          err instanceof RequestError && err.code === 'host_not_allowed'
            ? 'This address is not on the list of staging addresses of the site.'
            : err instanceof RequestError && err.code === 'forbidden'
              ? 'Your account has no access to this site.'
              : 'Sign-in failed.',
        );
      });
  }, [signedIn, projectKey, origin]);

  if (!signedIn) return <SignIn next={`${currentPath()}${location.search}`} />;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo />
      <p className="max-w-sm text-sm text-muted-foreground" role="status">
        {message}
      </p>
    </div>
  );
}
