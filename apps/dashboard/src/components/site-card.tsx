import type { ReactNode } from 'react';
import { ArrowRightIcon, CircleCheckIcon, LinkIcon } from 'lucide-react';
import { canManage } from '@stagepin/shared/roles';
import { AUTO_ARCHIVE_DAYS, type ProjectDTO } from '@stagepin/shared/schemas';
import { AppLink } from '@/components/app-link';
import { CopyButton } from '@/components/copy-button';
import { SitePreview } from '@/components/site-preview';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime, formatDeletionDay, formatRelative } from '@/lib/format';
import { isInstalled, siteUrl } from '@/lib/install';
import { cn } from '@/lib/utils';

const comments = (n: number) => `${n} open ${n === 1 ? 'comment' : 'comments'}`;

/** A link in a row of the list of sites. */
export const ROW_LINK = 'rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50';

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
    return <span className="font-medium text-primary">{canManage(site.role) ? 'Finish setup' : site.hosted ? 'Not uploaded yet' : 'Not installed yet'}</span>;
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

/** Marks next to the name: something not read yet, or a site that belongs to someone else. */
export function SiteMarks({ site }: { site: ProjectDTO }) {
  return (
    <>
      {!site.archivedAt && !!site.unread && (
        <Badge variant="outline" title="Comments and replies you have not opened yet">
          <span className="size-1.5 rounded-full bg-unread" aria-hidden="true" />
          {site.unread} unread
        </Badge>
      )}
      {site.role !== 'owner' && (
        <Badge variant="secondary" className="max-w-40 font-normal" title={`${site.ownerName} invited you to this site`}>
          <span className="truncate">Shared by {site.ownerName}</span>
        </Badge>
      )}
    </>
  );
}

/** The site's address. Once the widget runs there it opens the site, with the link that Copy link gives. */
export function SiteHost({ site }: { site: ProjectDTO }) {
  const [host, ...others] = site.allowedHosts;
  if (!host) return <>No address</>;
  return (
    <>
      {!site.archivedAt && isInstalled(site) ? (
        <a
          href={siteUrl(site)}
          target="_blank"
          rel="noopener"
          // Over the link that covers the whole card.
          className="relative z-10 rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {host}
        </a>
      ) : (
        host
      )}
      {others.length > 0 && ` +${others.length}`}
    </>
  );
}

/** The whole card opens the site's comments; Copy link on the picture is a shortcut for a mouse or keyboard. */
export function SiteCard({ site, menu }: { site: ProjectDTO; menu?: ReactNode }) {
  const host = site.allowedHosts[0];
  const archived = site.archivedAt !== null;
  // Said in the words of what the click brings up, so it does not read as opening the site itself.
  const action = !archived && !isInstalled(site) && canManage(site.role) ? 'Finish setup' : 'View comments';
  // A mouse over the card or the keyboard in it. Not plain focus: that stays on the menu button after a click.
  const reveal =
    'opacity-0 transition-opacity duration-150 group-hover/site:opacity-100 group-has-focus-visible/site:opacity-100 pointer-fine:flex';
  return (
    <article
      className="group/site relative flex min-w-0 flex-col rounded-xl border bg-card transition-[border-color,box-shadow] duration-200 hover:border-primary/60 hover:shadow-lg hover:shadow-primary/10"
      aria-label={site.name}
    >
      {/* Not cut off by the card itself, which would cut the ring of a focused link too. */}
      <div className="relative overflow-hidden rounded-t-[calc(var(--radius-xl)-1px)] border-b">
        <SitePreview
          site={site}
          className={cn(
            // The shape of a sharing picture, so that none of it is cut off.
            'aspect-[1200/630]',
            archived && 'opacity-70 grayscale',
          )}
        />
        {/* A picture of the click the whole card takes: the link itself is the name below. */}
        <div
          className={cn('pointer-events-none absolute inset-0 hidden items-center justify-center bg-black/50 backdrop-blur-[2px]', reveal)}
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
          >
            {site.openComments}
            <span className="sr-only">{site.openComments === 1 ? ' open comment' : ' open comments'}</span>
          </span>
        )}
        {!archived && host && isInstalled(site) && (
          <div className={cn('absolute right-3 bottom-3 z-10 hidden', reveal)}>
            <CopyButton text={siteUrl(site)} label="Copy link" icon={<LinkIcon data-icon="inline-start" />} className="shadow-sm" />
          </div>
        )}
      </div>
      <div className="flex items-start gap-2 px-4 py-3.5">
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
            <SiteHost site={site} />
          </p>
          {/* Only what is left to do, or when it was archived: the pin already counts the comments. */}
          {(archived || !isInstalled(site)) && (
            <p className="text-sm text-muted-foreground">
              <SiteStatus site={site} />
            </p>
          )}
        </div>
        {menu && <div className="relative z-10">{menu}</div>}
      </div>
      {/* Under the buttons, not beside them: the date needs the width of the card. */}
      {site.archivedAt && <p className="-mt-3 px-4 pb-3.5 text-sm text-muted-foreground">Will be deleted after {formatDeletionDay(site.archivedAt)}</p>}
    </article>
  );
}

export const SITE_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-6';
