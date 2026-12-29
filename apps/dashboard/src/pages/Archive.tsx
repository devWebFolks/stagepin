import { useState } from 'react';
import { ArchiveRestoreIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { ARCHIVE_KEPT_DAYS, AUTO_ARCHIVE_DAYS, type ProjectDTO } from '@stagepin/shared/schemas';
import { api } from '../api';
import { WebsiteInBox } from '@/components/illustrations';
import { CardsSkeleton, EmptyPage, ErrorText, PageHeader } from '@/components/page';
import { SiteLimitDialog } from '@/components/plans';
import { RowAction } from '@/components/row-action';
import { SITE_GRID, SiteCard } from '@/components/site-card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/errors';
import { useSites } from '@/lib/sites';

/** Sites that are done: their comments can be read, and one click brings a site back. */
export function ArchivePage() {
  const { sites, full, error, reload } = useSites();
  const [limited, setLimited] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ProjectDTO | null>(null);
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
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="sm" disabled={restoring !== null} aria-label={`Restore ${site.name}`} onClick={() => (full ? setLimited(true) : void restore(site))}>
                      <ArchiveRestoreIcon data-icon="inline-start" />
                      Restore
                    </Button>
                    <RowAction label={`Delete ${site.name}`} hint="Delete forever" disabled={restoring !== null} onClick={() => setToDelete(site)}>
                      <Trash2Icon />
                    </RowAction>
                  </div>
                )
              }
            />
          ))}
        </div>
      )}
      <SiteLimitDialog open={limited} onClose={() => setLimited(false)} />
      <DeleteSite site={toDelete} onDeleted={reload} onClose={() => setToDelete(null)} />
    </section>
  );
}

/** Asks before a site is deleted for good. Stays open with the reason when that fails. */
function DeleteSite({ site, onDeleted, onClose }: { site: ProjectDTO | null; onDeleted: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The site asked about last, so the text does not change while the dialog fades out.
  const [shown, setShown] = useState<ProjectDTO | null>(null);
  if (site && site !== shown) {
    setShown(site);
    setError(null);
  }

  const confirm = async (target: ProjectDTO) => {
    setBusy(true);
    setError(null);
    try {
      await api<void>('DELETE', `/projects/${target.id}`);
      await onDeleted();
      toast.success(`${target.name} deleted`);
      onClose();
    } catch (err) {
      setError(errorText(err, 'Could not delete the site'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={site !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {shown?.name} forever?</AlertDialogTitle>
          <AlertDialogDescription>
            The site is deleted for the whole team, with all its comments and files. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <ErrorText>{error}</ErrorText>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={() => shown && void confirm(shown)}>
            Delete site
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
