import { useEffect, useState } from 'react';
import { Loader2Icon, LogOutIcon } from 'lucide-react';
import { AgentAccessSchema, type AgentAllowedResponse, type AgentRequestDTO } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { currentPath } from '../router';
import { SignIn } from './SignIn';
import { AuthShell } from '@/components/auth-parts';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';

/** The button waits this long, so that a click meant for the page below does not land on it. */
const ARM_MS = 600;

/** What the agent asks for, in the words of OAuth. Null when it is not a request at all. */
function readRequest() {
  const params = new URLSearchParams(location.search);
  if (params.get('response_type') !== 'code' || params.get('code_challenge_method') !== 'S256') return null;
  const parsed = AgentAccessSchema.safeParse({
    clientId: params.get('client_id'),
    redirectUri: params.get('redirect_uri'),
    codeChallenge: params.get('code_challenge'),
    state: params.get('state') ?? undefined,
    resource: params.get('resource') ?? undefined,
  });
  return parsed.success ? parsed.data : null;
}

type Props = { siteId: string; email: string | null; onSignOut: () => Promise<void> };

/** Opened by an AI agent in the browser: /connect-agent/<site>?client_id=…. Allow sends it a code for its token. */
export function AllowAgent({ siteId, email, onSignOut }: Props) {
  const [request] = useState(readRequest);
  const [asked, setAsked] = useState<AgentRequestDTO | null>(null);
  const [invalid, setInvalid] = useState(request === null);
  const [noAccess, setNoAccess] = useState(false);
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState<'allowed' | 'cancelled' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Inside a frame another page could lay itself over the button.
  const framed = window.top !== window;
  const path = `/projects/${encodeURIComponent(siteId)}/agents`;

  const failed = (err: unknown, fallback: string) => {
    if (err instanceof RequestError && err.code === 'validation') setInvalid(true);
    else if (err instanceof RequestError && err.code === 'forbidden') setNoAccess(true);
    else setError(errorText(err, fallback));
  };
  const load = () => {
    setError(null);
    setNoAccess(false);
    api<AgentRequestDTO>('POST', `${path}/request`, request)
      .then(setAsked)
      .catch((err) => failed(err, 'Could not load the request'));
  };
  useEffect(() => {
    if (email && request && !framed) load();
  }, [email]);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setArmed(true), ARM_MS);
    return () => clearTimeout(timer);
  }, [asked]);

  if (framed) return null;
  if (invalid) return <AuthShell title="This sign-in does not work" description="Start it again in the agent. If that does not help, copy its command from the dashboard again." />;
  if (!email) return <SignIn next={`${currentPath()}${location.search}`} />;
  if (noAccess) {
    return (
      <AuthShell
        title="No access to this site"
        description={
          <>
            <span className="font-medium break-all text-foreground">{email}</span> is not on the site’s team. Use the account that has access.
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
      </AuthShell>
    );
  }
  if (!asked) {
    return (
      <AuthShell title="Connect an AI agent" description={error ? 'The request did not load.' : 'Loading the request.'}>
        {error ? (
          <>
            <ErrorText>{error}</ErrorText>
            <Button size="lg" onClick={load}>
              Try again
            </Button>
          </>
        ) : (
          <Skeleton className="h-10 w-full" />
        )}
      </AuthShell>
    );
  }
  // An app opens beside this page, which then stays.
  if (answered) return <AuthShell title={answered === 'allowed' ? `${asked.agent} is connected` : 'Not connected'} description={`Go back to ${asked.agent}. You can close this page.`} />;

  const allow = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api<AgentAllowedResponse>('POST', `${path}/allow`, request);
      location.assign(url);
      setAnswered('allowed');
    } catch (err) {
      failed(err, 'Could not connect the agent');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={`Connect ${asked.agent}?`}
      description={
        <>
          It can read the open comments of <span className="font-medium break-words text-foreground">{asked.site}</span> and mark them as in work. It cannot
          resolve, reply or delete.
        </>
      }
      note={
        <>
          Signed in as <span className="break-all">{email}</span>.{asked.host && ` Next you go to ${asked.host}.`}
        </>
      }
    >
      {error && <ErrorText>{error}</ErrorText>}
      <Button size="lg" disabled={!armed || busy} onClick={() => void allow()}>
        {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Allow
      </Button>
      <Button
        variant="ghost"
        size="lg"
        disabled={busy}
        onClick={() => {
          location.assign(asked.cancelUrl);
          setAnswered('cancelled');
        }}
      >
        Cancel
      </Button>
    </AuthShell>
  );
}
