import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { PlanInfo, PlanResponse, UsageResponse } from '@stagepin/shared/schemas';
import { api, load } from '../api';
import { href } from '../router';
import { CardsSkeleton, ErrorText, PageHeader } from '@/components/page';
import { LimitsCard, PlanCards, RequestAccessDialog, UsageCard } from '@/components/plans';
import { errorText } from '@/lib/errors';
import { useKept } from '@/lib/kept';
import { useMe } from '@/lib/me';

const PLAN = '/plan';
const USAGE = '/usage';

/** The plan of the signed-in person's own sites, what it has room for and what they use. */
export function PlanPage() {
  const email = useMe()?.user.email ?? '';
  const [plan, setPlan] = useKept<PlanInfo>(PLAN);
  const [usage, setUsage] = useKept<UsageResponse>(USAGE);
  const [asking, setAsking] = useState(() => new URLSearchParams(location.search).has('request'));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Asked for once: a reload shows the page itself.
    if (asking) history.replaceState(history.state, '', href(PLAN));
    let alive = true;
    Promise.all([load<PlanResponse>(PLAN), load<UsageResponse>(USAGE)])
      .then(([p, u]) => alive && (setPlan(p.plan), setUsage(u)))
      .catch((err) => alive && setError(errorText(err, 'Could not load your plan')));
    return () => {
      alive = false;
    };
  }, [setPlan, setUsage]);

  const send = async (note: string) => {
    setPlan((await api<PlanResponse>('POST', '/plan/request', { note })).plan);
    setAsking(false);
    toast.success('Request sent');
  };

  const free = plan?.name === 'free';
  return (
    <section className="flex max-w-4xl flex-col gap-6">
      <PageHeader title="Plan" />
      {error && <ErrorText>{error}</ErrorText>}
      {plan && usage ? (
        <>
          <PlanCards plan={plan} email={email} onRequest={() => setAsking(true)} />
          {free && <LimitsCard plan={plan} usage={usage} />}
          <UsageCard usage={usage} unlimited={!free} />
          <RequestAccessDialog open={asking && free && !plan.requestedAt} email={email} onClose={() => setAsking(false)} onSend={send} />
        </>
      ) : (
        !error && <CardsSkeleton />
      )}
    </section>
  );
}
