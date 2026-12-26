import { useEffect, useState } from 'react';
import { Loader2Icon, LogOutIcon, UsersIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import type { AcceptInviteResponse, InvitePreviewResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { href, navigate } from '../router';
import { AuthShell, GoogleButton, useProviders } from '@/components/auth-parts';
import { ErrorText } from '@/components/page';
import { PersonAvatar } from '@/components/person-avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';

const STATUS_TEXT: Record<Exclude<InvitePreviewResponse['status'], 'valid'>, string> = {
  used: 'This invite link was already used. Ask for a new one.',
  expired: 'This invite link has expired. Ask for a new one.',
  revoked: 'This invite link is no longer active. Ask for a new one.',
};

/**
 * /invite/<token>: a one-time link into one project, for one email address. Signed out, the
 * person signs in (or signs up) with it and comes back here; signed in, one click joins.
 */
export function InvitePage({ token, signedIn, onSignOut }: { token: string; signedIn: boolean; onSignOut: () => Promise<void> }) {
  const providers = useProviders();
  const [preview, setPreview] = useState<InvitePreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const self = `/invite/${token}`;

  useEffect(() => {
    api<InvitePreviewResponse>('GET', `/invites/${encodeURIComponent(token)}`)
      .then(setPreview)
      .catch((err) => setError(errorText(err, 'This invite link is not valid')));
  }, [token]);

  const join = async () => {
    setJoining(true);
    setError(null);
    try {
      const { projectId } = await api<AcceptInviteResponse>('POST', `/invites/${encodeURIComponent(token)}/accept`);
      navigate(`/projects/${projectId}`, true);
    } catch (err) {
      setError(errorText(err, 'Could not join the site'));
      setJoining(false);
    }
  };

  if (!preview) {
    return (
      <AuthShell title="Invite" description={`An invite to a site's team in ${BRAND.name}.`}>
        {error ? <ErrorText>{error}</ErrorText> : <Skeleton className="h-10 w-full" />}
      </AuthShell>
    );
  }

  const valid = preview.status === 'valid';
  return (
    <AuthShell
      title={`Join ${preview.projectName}`}
      description={`${preview.inviterName} invited you to this site's team in ${BRAND.name}. You will see the comments on it, reply and resolve them.`}
    >
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <PersonAvatar name={preview.inviterName} src={preview.inviterAvatar} className="size-9" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{preview.projectName}</span>
          <span className="truncate text-xs text-muted-foreground">Invited by {preview.inviterName}</span>
        </div>
      </div>
      {preview.status !== 'valid' ? (
        <ErrorText>{STATUS_TEXT[preview.status]}</ErrorText>
      ) : signedIn && preview.forMe === false ? (
        <>
          <p className="text-sm">
            This invite is for <span className="font-medium break-all">{preview.email}</span>. Sign in with that email.
          </p>
          <Button
            size="lg"
            disabled={leaving}
            onClick={async () => {
              setLeaving(true);
              await onSignOut();
            }}
          >
            {leaving ? <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" /> : <LogOutIcon data-icon="inline-start" />}
            Use another account
          </Button>
        </>
      ) : signedIn ? (
        <Button size="lg" disabled={joining} onClick={join}>
          {joining ? (
            <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />
          ) : (
            <UsersIcon data-icon="inline-start" />
          )}
          Join site
        </Button>
      ) : (
        <>
          <p className="text-sm">
            Sign in as <span className="font-medium break-all">{preview.email}</span> to join.
          </p>
          {providers?.google && <GoogleButton next={self} />}
          <p className="text-center text-sm text-muted-foreground">
            {providers?.google && 'No Google account? '}
            <a
              href={href(`/sign-in?next=${encodeURIComponent(self)}`)}
              className="font-medium text-foreground underline-offset-4 hover:underline"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/sign-in?next=${encodeURIComponent(self)}`);
              }}
            >
              Sign in with email
            </a>
          </p>
        </>
      )}
      {error && valid && <ErrorText>{error}</ErrorText>}
    </AuthShell>
  );
}
