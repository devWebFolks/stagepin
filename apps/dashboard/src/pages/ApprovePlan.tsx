import { useEffect, useState } from 'react';
import { Loader2Icon } from 'lucide-react';
import type { PlanRequestDTO } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { href } from '../router';
import { AuthShell } from '@/components/auth-parts';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/errors';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Where the link in a request for Unlimited leads: /approve-plan#token=…. Mail scanners open
 * links too, so access opens only on the click here. No sign-in: the link is the permission.
 */
export function ApprovePlan() {
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token') ?? '');
  const [request, setRequest] = useState<PlanRequestDTO | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (path: '/plan/find' | '/plan/approve', fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      setRequest(await api<PlanRequestDTO>('POST', path, { token }));
    } catch (err) {
      if (err instanceof RequestError && err.code === 'validation') setInvalid(true);
      else setError(errorText(err, fallback));
    } finally {
      setBusy(false);
    }
  };
  const find = () => ask('/plan/find', 'Could not load the request. Try again.');
  useEffect(() => {
    // The token does not stay in the address bar or in the history.
    history.replaceState(history.state, '', href('/approve-plan'));
    void find();
  }, []);

  if (invalid) return <AuthShell title="This link is not valid" description="Open it again from the email, or copy the whole link." />;
  if (!request) {
    return (
      <AuthShell title="Request for Unlimited" description={busy ? 'Loading the request.' : 'The request did not load.'}>
        {error && <ErrorText>{error}</ErrorText>}
        <Button size="lg" disabled={busy} onClick={find}>
          {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
          Try again
        </Button>
      </AuthShell>
    );
  }
  if (request.approvedAt) {
    return <AuthShell title="Access approved" description={`${request.name} (${request.email}) is on Unlimited. We emailed them about it.`} />;
  }
  return (
    <AuthShell title={`Give ${request.name} Unlimited?`} description="No limits on sites, people and files, with the Chrome extension and .zip upload.">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Email</dt>
        <dd className="break-all">{request.email}</dd>
        <dt className="text-muted-foreground">Uses now</dt>
        <dd>
          {count(request.sites, 'site', 'sites')}, {count(request.people, 'person', 'people')}, {count(request.comments, 'comment', 'comments')}
        </dd>
        {request.note && (
          <>
            <dt className="text-muted-foreground">Note</dt>
            <dd className="break-words whitespace-pre-line">{request.note}</dd>
          </>
        )}
      </dl>
      {error && <ErrorText>{error}</ErrorText>}
      <Button size="lg" disabled={busy} onClick={() => ask('/plan/approve', 'Could not approve the request. Try again.')}>
        {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Approve access
      </Button>
    </AuthShell>
  );
}
