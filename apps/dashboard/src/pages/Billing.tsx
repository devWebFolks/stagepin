import { useEffect, useState } from 'react';
import { fileSize } from '@stagepin/shared/attachments';
import { BRAND } from '@stagepin/shared/brand';
import type { UsageResponse } from '@stagepin/shared/schemas';
import { load } from '../api';
import { ErrorText, PageHeader } from '@/components/page';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';
import { useKept } from '@/lib/kept';

const PATH = '/usage';

type Row = { key: keyof UsageResponse; label: string; hint?: string; size?: boolean };

/** Everything a plan could count one day. For now the page only shows it. */
const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: 'Sites',
    rows: [
      { key: 'activeSites', label: 'Active sites' },
      { key: 'archivedSites', label: 'Archived sites' },
      { key: 'uploadedSites', label: 'Uploaded sites', hint: `Added as a .zip and hosted by ${BRAND.name}` },
    ],
  },
  {
    title: 'People',
    rows: [
      { key: 'teamMembers', label: 'Team members', hint: 'You and everyone on your sites, each counted once' },
      { key: 'pendingInvites', label: 'Pending invites' },
      { key: 'guests', label: 'Guests', hint: 'People who gave their name to comment without an account' },
    ],
  },
  {
    title: 'Comments',
    rows: [
      { key: 'comments', label: 'Comments' },
      { key: 'replies', label: 'Replies' },
      { key: 'recentComments', label: 'Last 30 days', hint: 'Comments and replies together' },
      { key: 'pages', label: 'Pages with comments' },
    ],
  },
  {
    title: 'Files and storage',
    rows: [
      { key: 'attachments', label: 'Attached files' },
      { key: 'screenshots', label: 'Screenshots' },
      { key: 'commentBytes', label: 'Storage for files and screenshots', size: true },
      { key: 'siteBytes', label: 'Storage for uploaded sites', size: true },
    ],
  },
  {
    title: 'Integrations',
    rows: [
      { key: 'slackSites', label: 'Sites connected to Slack' },
      { key: 'agentKeys', label: 'Connected AI agents' },
    ],
  },
];

const NUMBER = new Intl.NumberFormat('en');

/** There are no paid plans yet, and the page says just that. Plans and invoices come here once they exist. */
export function BillingPage() {
  const [usage, setUsage] = useKept<UsageResponse>(PATH);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    load<UsageResponse>(PATH)
      .then((res) => alive && setUsage(res))
      .catch((err) => alive && setError(errorText(err, 'Could not load your usage')));
    return () => {
      alive = false;
    };
  }, [setUsage]);

  const shown = ({ key, size }: Row) => {
    if (!usage) return error ? '–' : <Skeleton className="h-5 w-10" />;
    // Nothing stored is "0 KB", not the smallest size a file can have.
    return size ? (usage[key] ? fileSize(usage[key]) : '0 KB') : NUMBER.format(usage[key]);
  };

  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="Billing" />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Your plan</h2>
          </CardTitle>
          <CardDescription>{BRAND.name} has no paid plans yet, so there is nothing to pay.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-2xl font-semibold tracking-tight">Free</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Your usage</h2>
          </CardTitle>
          <CardDescription>Everything on the sites you own, archived ones included. Nothing here is limited by a plan.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-8">
          {error && <ErrorText>{error}</ErrorText>}
          {GROUPS.map(({ title, rows }) => (
            <section key={title} aria-label={title}>
              <h3 className="mb-1 font-medium">{title}</h3>
              <dl className="divide-y">
                {rows.map((row) => (
                  <div key={row.key} className="flex items-center justify-between gap-4 py-3 last:pb-0">
                    <dt className="min-w-0 text-muted-foreground">
                      {row.label}
                      {row.hint && <span className="block text-xs">{row.hint}</span>}
                    </dt>
                    <dd className="shrink-0 font-medium tabular-nums">{shown(row)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
