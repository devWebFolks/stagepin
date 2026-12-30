import { useState, type FormEvent, type ReactNode } from 'react';
import { CheckIcon, ClockIcon, Loader2Icon } from 'lucide-react';
import { fileSize } from '@stagepin/shared/attachments';
import { BRAND } from '@stagepin/shared/brand';
import { FREE_LIMITS } from '@stagepin/shared/plans';
import { ARCHIVE_KEPT_DAYS, type PlanInfo, type UsageResponse } from '@stagepin/shared/schemas';
import { navigate } from '../router';
import { ErrorText } from '@/components/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { errorText } from '@/lib/errors';
import { formatDay } from '@/lib/format';

/** The Plan page with the request in front. */
export const REQUEST_PATH = '/plan?request';

function Points({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

const FREE_POINTS = [
  '1 active site',
  '3 people in the team, you included',
  '100 MB for files and screenshots',
  'Unlimited comments, guests and pages',
  'Added with a code snippet',
  'Slack and AI agents',
];
const UNLIMITED_POINTS = [
  'Unlimited active sites',
  'Unlimited people in the team',
  'Unlimited files and screenshots',
  'Chrome extension, no code on the site',
  'Sites uploaded as a .zip, hosted by us',
  'Screen recordings, kept in your Google Drive',
  'Everything in Free',
];

/** Both plans side by side on Free. Once on Unlimited there is nothing left to choose, so one card is enough. */
export function PlanCards({ plan, email, onRequest }: { plan: PlanInfo; email: string; onRequest: () => void }) {
  if (plan.name === 'unlimited') {
    return (
      <Card className="[--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2.5 text-2xl">
            <h2>Unlimited</h2>
            <Badge variant="secondary">Your plan</Badge>
          </CardTitle>
          <CardDescription>{plan.since && `Open since ${formatDay(plan.since)}. `}Add as many sites and people as you need.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="[--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2.5 text-2xl">
            <h2>Free</h2>
            <Badge variant="secondary">Your plan</Badge>
          </CardTitle>
          <CardDescription>For one site in review at a time.</CardDescription>
        </CardHeader>
        <CardContent>
          <Points items={FREE_POINTS} />
        </CardContent>
      </Card>
      <Card className="ring-2 ring-primary/70 [--card-spacing:--spacing(6)]">
        <CardHeader>
          <CardTitle className="text-2xl">
            <h2>Unlimited</h2>
          </CardTitle>
          <CardDescription>For teams with several sites. Opened by request.</CardDescription>
        </CardHeader>
        <CardContent className="flex-1">
          <Points items={UNLIMITED_POINTS} />
        </CardContent>
        <CardContent>
          {plan.requestedAt ? (
            <div className="flex gap-2.5 rounded-lg bg-muted px-3.5 py-3" role="status">
              <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <p>
                <span className="font-medium">Requested on {formatDay(plan.requestedAt)}</span>
                <span className="block text-muted-foreground">
                  We’ll email <span className="break-all">{email}</span> once it’s approved.
                </span>
              </p>
            </div>
          ) : (
            <Button size="lg" className="w-full" onClick={onRequest}>
              Request access
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** One optional question, so that whoever approves knows who is asking. */
export function RequestAccessDialog({ open, email, onClose, onSend }: { open: boolean; email: string; onClose: () => void; onSend: (note: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get('note') ?? '').trim();
    setBusy(true);
    setError(null);
    try {
      await onSend(note);
    } catch (err) {
      setError(errorText(err, 'Could not send the request. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="gap-5 p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Request Unlimited</DialogTitle>
          <DialogDescription>We read every request and reply to {email}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Label htmlFor="note">
              What will you use {BRAND.name} for? <span className="font-normal text-muted-foreground">Optional</span>
            </Label>
            <textarea
              id="note"
              name="note"
              rows={3}
              maxLength={500}
              className="w-full resize-none rounded-lg border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          <Button type="submit" size="lg" disabled={busy} aria-busy={busy}>
            {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
            Send request
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const NUMBER = new Intl.NumberFormat('en');
const size = (bytes: number) => (bytes ? fileSize(bytes) : '0 KB');

function Meter({ label, hint, used, limit, format = NUMBER.format }: { label: string; hint: string; used: number; limit: number; format?: (n: number) => string }) {
  const full = used >= limit;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-medium">{label}</span>
        <span className="shrink-0 tabular-nums">
          <span className="font-medium">{format(used)}</span> <span className="text-muted-foreground">of {format(limit)}</span>
        </span>
      </div>
      <Progress value={Math.min(100, (used / limit) * 100)} aria-label={`${label}: ${format(used)} of ${format(limit)}`} />
      <p className="text-xs text-muted-foreground">{full ? <span className="font-medium text-foreground">Limit reached. </span> : null}{hint}</p>
    </div>
  );
}

/** On Free: what is limited, with bars. */
export function LimitsCard({ plan, usage }: { plan: PlanInfo; usage: UsageResponse }) {
  return (
    <Card className="[--card-spacing:--spacing(6)]">
      <CardHeader>
        <CardTitle>
          <h2>Free plan limits</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-x-8 gap-y-6 sm:grid-cols-3">
        <Meter label="Active sites" used={usage.activeSites} limit={FREE_LIMITS.sites} hint="Archived sites don’t count." />
        <Meter label="Team" used={plan.people} limit={FREE_LIMITS.people} hint="You, your team and pending invites." />
        <Meter label="Files" used={usage.commentBytes} limit={FREE_LIMITS.bytes} format={size} hint="Attached files and screenshots." />
      </CardContent>
    </Card>
  );
}

type Row = [label: string, value: string];

/** Everything counted. What has a bar above is not repeated here. */
export function UsageCard({ usage, unlimited }: { usage: UsageResponse; unlimited: boolean }) {
  const n = NUMBER.format;
  const groups: { title: string; rows: Row[] }[] = [
    {
      title: 'Sites',
      rows: [...(unlimited ? [['Active sites', n(usage.activeSites)] as Row] : []), ['Archived sites', n(usage.archivedSites)], ...(unlimited ? [['Uploaded as a .zip', n(usage.uploadedSites)] as Row] : [])],
    },
    {
      title: 'People',
      rows: [...(unlimited ? ([['Team members', n(usage.teamMembers)], ['Pending invites', n(usage.pendingInvites)]] as Row[]) : []), ['Guests', n(usage.guests)]],
    },
    {
      title: 'Comments',
      rows: [['Comments', n(usage.comments)], ['Replies', n(usage.replies)], ['Last 30 days', n(usage.recentComments)], ['Pages with comments', n(usage.pages)]],
    },
    {
      title: 'Files',
      rows: [
        ['Attached files', n(usage.attachments)],
        ['Screenshots', n(usage.screenshots)],
        ...(unlimited ? ([['Files and screenshots', size(usage.commentBytes)], ['Uploaded sites', size(usage.siteBytes)]] as Row[]) : []),
      ],
    },
    { title: 'Integrations', rows: [['Sites connected to Slack', n(usage.slackSites)], ['Connected AI agents', n(usage.agentKeys)]] },
  ];
  return (
    <Card className="[--card-spacing:--spacing(6)]">
      <CardHeader>
        <CardTitle>
          <h2>{unlimited ? 'Your usage' : 'Also used, without limits'}</h2>
        </CardTitle>
        <CardDescription>On the sites you own, archived ones included.</CardDescription>
      </CardHeader>
      <CardContent className="gap-x-12 sm:columns-2">
        {groups.map(({ title, rows }) => (
          <section key={title} aria-label={title} className="mb-6 break-inside-avoid">
            <h3 className="mb-1 font-medium">{title}</h3>
            <dl className="divide-y">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="shrink-0 font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

/** Instead of adding or restoring a site once the one site of Free is in use. */
export function SiteLimitDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="gap-5 p-6 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Free includes 1 active site</DialogTitle>
          <DialogDescription>Request Unlimited to add more, or archive the site you have. Archived sites are deleted after {ARCHIVE_KEPT_DAYS} days.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={() => navigate(REQUEST_PATH)}>
            Request access
          </Button>
          <Button size="lg" variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
