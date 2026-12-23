import { useEffect, useState } from 'react';
import { Loader2Icon, LogOutIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import { looksLikeEmail, splitEmails } from '@stagepin/shared/emails';
import type { CreateInviteResponse, ProjectDTO, ProjectResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { currentPath } from '../router';
import { SignIn } from './SignIn';
import { AuthShell } from '@/components/auth-parts';
import { CopyButton } from '@/components/copy-button';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';

/** As many as a person can read before agreeing. */
const MAX_EMAILS = 10;
/** The button waits this long, so that a click meant for the page below does not land on it. */
const ARM_MS = 600;

/**
 * Small window opened by Share on the site: /confirm-invite?project=<id>&emails=<a,b>.
 * Any script of that site can open it too, so nothing is sent until the person has seen
 * who is invited and pressed the button here, where the site's scripts cannot reach.
 */
export function ConfirmInvite({ email: account, onSignOut }: { email: string | null; onSignOut: () => Promise<void> }) {
  const params = new URLSearchParams(location.search);
  const id = params.get('project') ?? '';
  const [emails, setEmails] = useState(() => splitEmails(params.get('emails') ?? '').filter(looksLikeEmail).slice(0, MAX_EMAILS));
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [unsent, setUnsent] = useState<{ email: string; url: string }[]>([]);
  const [noAccess, setNoAccess] = useState(false);
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Inside a frame another page could lay itself over the button.
  const framed = window.top !== window;

  useEffect(() => {
    if (!account || framed) return;
    setNoAccess(false);
    setError(null);
    api<ProjectResponse>('GET', `/projects/${encodeURIComponent(id)}`)
      .then((d) => setProject(d.project))
      .catch((err) => {
        // The API gives the same answer to someone not on the team and for a site that does not exist.
        if (err instanceof RequestError && err.code === 'forbidden') return setNoAccess(true);
        setError(errorText(err, 'Could not load the site'));
      });
  }, [id, account]);
  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => setArmed(true), ARM_MS);
    return () => clearTimeout(timer);
  }, [project]);

  if (framed) return null;
  if (!account) return <SignIn next={`${currentPath()}${location.search}`} />;

  if (noAccess) {
    return (
      <AuthShell
        title="No access to this site"
        description={
          <>
            <span className="font-medium break-all text-foreground">{account}</span> is not on the site’s team, so it cannot invite
            people. Use the account that has access.
          </>
        }
      >
        <Button
          size="lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onSignOut();
            setBusy(false);
          }}
        >
          {busy ? <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" /> : <LogOutIcon data-icon="inline-start" />}
          Use another account
        </Button>
        <Button variant="outline" size="lg" onClick={() => window.close()}>
          Close window
        </Button>
      </AuthShell>
    );
  }

  const send = async () => {
    setBusy(true);
    setError(null);
    const failed: typeof unsent = [];
    let left = emails;
    try {
      for (const email of emails) {
        const res = await api<CreateInviteResponse>('POST', `/projects/${encodeURIComponent(id)}/invites`, { email });
        left = left.filter((e) => e !== email);
        if (!res.emailed && res.invite.url) failed.push({ email, url: res.invite.url });
      }
    } catch (err) {
      setError(errorText(err, 'Could not send the invite'));
    }
    // Says only that something changed; the site then asks for its list again.
    if (left.length < emails.length) window.opener?.postMessage({ type: `${BRAND.slug}:invited`, left }, '*');
    setEmails(left);
    setUnsent(failed);
    setBusy(false);
    if (left.length === 0 && failed.length === 0) window.close();
  };

  if (unsent.length > 0 && emails.length === 0) {
    return (
      <AuthShell title="The email did not go out" description="Send the invite yourself. Only the invited person can use it.">
        <ul className="flex flex-col gap-2">
          {unsent.map((u) => (
            <li key={u.email} className="flex items-center gap-3">
              <span className="min-w-0 flex-1 text-sm break-all">{u.email}</span>
              <CopyButton text={u.url} label="Copy invite" />
            </li>
          ))}
        </ul>
        <Button variant="outline" size="lg" onClick={() => window.close()}>
          Close window
        </Button>
      </AuthShell>
    );
  }
  if (emails.length === 0) {
    return (
      <AuthShell title={project ? 'Invite sent' : 'Nobody to invite'} description="You can close this window and go back to the site.">
        <Button variant="outline" size="lg" onClick={() => window.close()}>
          Close window
        </Button>
      </AuthShell>
    );
  }
  return (
    <AuthShell
      title={project ? `Invite to ${project.name}?` : 'Invite to the site?'}
      description="They get an email and join the site’s team: see the comments, reply and resolve them."
    >
      <ul className="flex flex-col divide-y rounded-lg border px-3" aria-label="People to invite">
        {emails.map((email) => (
          <li key={email} className="py-2.5 text-sm font-medium break-all">
            {email}
          </li>
        ))}
      </ul>
      {error && <ErrorText>{error}</ErrorText>}
      {project ? (
        <Button size="lg" disabled={!armed || busy} onClick={send}>
          {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
          {emails.length === 1 ? 'Send invite' : `Send ${emails.length} invites`}
        </Button>
      ) : (
        !error && <Skeleton className="h-10 w-full" />
      )}
      <Button variant="ghost" size="lg" onClick={() => window.close()}>
        Cancel
      </Button>
    </AuthShell>
  );
}
