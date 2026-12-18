import { BRAND } from '@stagepin/shared/brand';
import { PageHeader } from '@/components/page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useSites } from '@/lib/sites';

/** There are no paid plans yet, and the page says just that. Plans and invoices come here once they exist. */
export function BillingPage() {
  const { sites } = useSites();
  const own = sites?.filter((s) => s.role === 'owner');
  const usage = [
    { label: 'Active sites', value: own?.filter((s) => !s.archivedAt).length },
    { label: 'Archived sites', value: own?.filter((s) => s.archivedAt).length },
  ];
  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="Billing" />
      <div className="flex flex-col gap-1 rounded-xl bg-brand-fill p-6 text-primary-foreground">
        <h2 className="text-sm font-medium">Your plan</h2>
        <p className="text-3xl font-semibold tracking-tight">Free</p>
        <p className="mt-2 max-w-md text-sm">{BRAND.name} has no paid plans yet. There is nothing to pay and no card to add.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Your usage</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="divide-y">
            {usage.map(({ label, value }) => (
              <div key={label} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{value ?? <Skeleton className="h-5 w-6" />}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </section>
  );
}
