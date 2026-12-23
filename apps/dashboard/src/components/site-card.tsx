import type { ReactNode } from 'react';
import { ArrowRightIcon, CircleCheckIcon, ExternalLinkIcon, Share2Icon } from 'lucide-react';
import { AUTO_ARCHIVE_DAYS, type ProjectDTO } from '@stagepin/shared/schemas';
import { AppLink } from '@/components/app-link';
import { SitePreview } from '@/components/site-preview';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime, formatRelative } from '@/lib/format';
import { isInstalled, siteUrl } from '@/lib/install';
import { hasNews } from '@/lib/seen';
import { cn } from '@/lib/utils';

const comments = (n: number) => `${n} open ${n === 1 ? 'comment' : 'comments'}`;

/** Where the site stands, in one line: what is left to do comes first. */
export function SiteStatus({ site }: { site: ProjectDTO }) {
  if (site.archivedAt) {
    const when = formatRelative(site.archivedAt);
    return site.autoArchived ? (
      <span title={`Nobody used it for ${AUTO_ARCHIVE_DAYS} days. ${formatDateTime(site.archivedAt)}`}>Archived automatically {when}</span>
    ) : (
      <span title={formatDateTime(site.archivedAt)}>Archived {when}</span>
    );
  }
  if (!isInstalled(site)) {
    return <span className="font-medium text-primary">{site.role === 'owner' ? 'Finish setup' : 'Not installed yet'}</span>;
  }
  if (site.openComments > 0) return <span className="font-medium text-foreground">{comments(site.openComments)}</span>;
  if (!site.lastCommentAt) return <>No comments yet</>;
  return (
    <span className="inline-flex items-center gap-1">
      <CircleCheckIcon className="size-3.5" aria-hidden="true" />
      All resolved
    </span>
  );
}

/** Marks next to the name: something new from a client, or a site that belongs to someone else. */
export function SiteMarks({ site }: { site: ProjectDTO }) {
  return (
    <>
      {!site.archivedAt && hasNews(site) && (
        <Badge variant="outline" title="New comments from people with the link">
          <span className="size-1.5 rounded-full bg-spark" aria-hidden="true" />
          New
        </Badge>
      )}
      {site.role === 'member' && (
        <Badge variant="secondary" className="max-w-40 font-normal" title={`${site.ownerName} invited you to this site`}>
          <span className="truncate">Shared by {site.ownerName}</span>
        </Badge>
      )}
    </>
  );
}

/** The whole card opens the site's comments; the buttons on the picture are shortcuts for a mouse or keyboard. */
export function SiteCard({ site, menu }: { site: ProjectDTO; menu?: ReactNode }) {
  const host = site.allowedHosts[0];
  const archived = site.archivedAt !== null;
  // Said in the words of what the click brings up, so it does not read like Open site next to it.
  const action = !archived && !isInstalled(site) && site.role === 'owner' ? 'Finish setup' : 'View comments';
  // A mouse over the card or the keyboard in it. Not plain focus: that stays on the menu button after a click.
  const reveal =
    'opacity-0 transition-opacity duration-150 group-hover/site:opacity-100 group-has-focus-visible/site:opacity-100 pointer-fine:flex';
  const shortcut = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shadow-sm');
  return (
    <article className="group/site relative flex min-w-0 flex-col gap-3" aria-label={site.name}>
      <div className="relative">
        <SitePreview
          site={site}
          className={cn(
            // The shape of a sharing picture, so that none of it is cut off.
            'aspect-[1200/630] rounded-xl ring-1 ring-border transition-[box-shadow] duration-200 group-hover/site:shadow-lg group-hover/site:shadow-primary/10 group-hover/site:ring-2 group-hover/site:ring-primary/60',
            archived && 'opacity-70 grayscale',
          )}
        />
        {/* A picture of the click the whole card takes: the link itself is the name below. */}
        <div
          className={cn('pointer-events-none absolute inset-0 hidden items-center justify-center rounded-xl bg-black/50 backdrop-blur-[2px]', reveal)}
          aria-hidden="true"
        >
          <span className={cn(buttonVariants(), 'shadow-md')}>
            {action}
            <ArrowRightIcon data-icon="inline-end" />
          </span>
        </div>
        {!archived && site.openComments > 0 && (
          <span
            // The shape of the pin on the site and of the logo: a circle with one corner left.
            className="absolute bottom-3 left-3 flex h-7 min-w-7 items-center justify-center rounded-full rounded-bl-sm bg-brand-fill px-2 text-xs font-semibold text-primary-foreground tabular-nums shadow-md ring-2 ring-background"
            aria-hidden="true"
          >
            {site.openComments}
          </span>
        )}
        {!archived && host && isInstalled(site) && (
          <div className={cn('absolute right-3 bottom-3 z-10 hidden gap-2', reveal)}>
            <AppLink to={`/projects/${site.id}/links`} className={shortcut}>
              <Share2Icon data-icon="inline-start" />
              Share
            </AppLink>
            <a href={siteUrl(site)} target="_blank" rel="noopener" className={shortcut}>
              Open site
              <ExternalLinkIcon data-icon="inline-end" />
            </a>
          </div>
        )}
      </div>
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 truncate font-medium">
              <AppLink
                to={`/projects/${site.id}`}
                className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
              >
                {site.name}
              </AppLink>
            </h2>
            <SiteMarks site={site} />
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {host ?? 'No address'}
            {site.allowedHosts.length > 1 && ` +${site.allowedHosts.length - 1}`}
          </p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
            <SiteStatus site={site} />
            {!archived && site.lastCommentAt && (
              <span title={`Last comment ${formatDateTime(site.lastCommentAt)}`}>· {formatRelative(site.lastCommentAt)}</span>
            )}
          </p>
        </div>
        {menu && <div className="relative z-10">{menu}</div>}
      </div>
    </article>
  );
}

export const SITE_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-6 gap-y-8';
