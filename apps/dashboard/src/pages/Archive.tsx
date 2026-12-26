import { useState } from 'react';
import { ArchiveRestoreIcon } from 'lucide-react';
import { toast } from 'sonner';
import { ARCHIVE_KEPT_DAYS, AUTO_ARCHIVE_DAYS, type ProjectDTO } from '@stagepin/shared/schemas';
import { api } from '../api';
import { WebsiteInBox } from '@/components/illustrations';
import { CardsSkeleton, EmptyPage, ErrorText, PageHeader } from '@/components/page';
import { SITE_GRID, SiteCard } from '@/components/site-card';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/errors';
import { useSites } from '@/lib/sites';

/** Sites that are done: their comments can be read, and one click brings a site back. */
export function ArchivePage() {
  const { sites, error, reload } = useSites();
  const [restoring, setRestoring] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const archived = (sites ?? []).filter((s) => s.archivedAt).sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));

  const restore = async (site: ProjectDTO) => {
    setRestoring(site.id);
    setActionError(null);
    try {
      await api('PATCH', `/projects/${site.id}`, { archived: false });
      await reload();
      toast.success(`${site.name} is back in Sites`);
    } catch (err) {
      setActionError(errorText(err, 'Could not restore the site'));
    } finally {
      setRestoring(null);
    }
  };

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title="Archive" description={`Finished sites, and sites nobody used for ${AUTO_ARCHIVE_DAYS} days. The widget is off on them. After ${ARCHIVE_KEPT_DAYS} days here a site is deleted with its comments and files.`} />
      {(actionError ?? error) && <ErrorText>{actionError ?? error}</ErrorText>}
      {sites === null ? (
        !error && <CardsSkeleton />
      ) : archived.length === 0 ? (
        <EmptyPage art={<WebsiteInBox />} title="Nothing archived yet">
          When a site goes live, archive it from its menu in Sites. A site nobody uses for {AUTO_ARCHIVE_DAYS} days comes here by itself. You can restore it within {ARCHIVE_KEPT_DAYS} days, then it is deleted with its comments and files.
        </EmptyPage>
      ) : (
        <div className={SITE_GRID}>
          {archived.map((site) => (
            <SiteCard
              key={site.id}
              site={site}
              menu={
                site.role === 'owner' && (
                  <Button variant="outline" size="sm" disabled={restoring !== null} aria-label={`Restore ${site.name}`} onClick={() => restore(site)}>
                    <ArchiveRestoreIcon data-icon="inline-start" />
                    Restore
                  </Button>
                )
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}
