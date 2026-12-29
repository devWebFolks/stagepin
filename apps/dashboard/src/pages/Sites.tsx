import { useEffect, useState, type FormEvent } from 'react';
import { ArchiveIcon, ExternalLinkIcon, LayoutGridIcon, ListIcon, MoreHorizontalIcon, PencilIcon, SearchIcon, SearchXIcon } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import { canManage } from '@stagepin/shared/roles';
import { ARCHIVE_KEPT_DAYS, type ProjectDTO } from '@stagepin/shared/schemas';
import { api } from '../api';
import { AddIcon } from '@/components/add-icon';
import { ExtensionUpdate } from '@/components/extension-update';
import { NewSiteDialog } from '@/components/new-site-dialog';
import { AppLink } from '@/components/app-link';
import { CardsSkeleton, EmptyState, ErrorText, PageHeader } from '@/components/page';
import { ROW_LINK, SITE_GRID, SiteCard, SiteHost, SiteMarks, SiteStatus } from '@/components/site-card';
import { SiteLimitDialog } from '@/components/plans';
import { DrawnPage, SitePreview } from '@/components/site-preview';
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
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { errorText } from '@/lib/errors';
import { formatDateTime, formatRelative } from '@/lib/format';
import { isInstalled, siteUrl } from '@/lib/install';
import { cn } from '@/lib/utils';
import { useSites } from '@/lib/sites';

type View = 'grid' | 'list';
type Sort = 'activity' | 'created' | 'name';
type Show = 'all' | 'mine' | 'shared';

const SORTS: { value: Sort; label: string }[] = [
  { value: 'activity', label: 'Last activity' },
  { value: 'created', label: 'Date created' },
  { value: 'name', label: 'Name' },
];
const FILTERS: { value: Show; label: string; has: (s: ProjectDTO) => boolean }[] = [
  { value: 'all', label: 'All', has: () => true },
  { value: 'mine', label: 'Created by me', has: (s) => s.role === 'owner' },
  { value: 'shared', label: 'Shared with me', has: (s) => s.role !== 'owner' },
];

const activityOf = (s: ProjectDTO) => s.lastCommentAt ?? s.createdAt;
const COMPARE: Record<Sort, (a: ProjectDTO, b: ProjectDTO) => number> = {
  activity: (a, b) => activityOf(b).localeCompare(activityOf(a)),
  created: (a, b) => b.createdAt.localeCompare(a.createdAt),
  name: (a, b) => a.name.localeCompare(b.name),
};

// How this person likes the list is kept in the browser; a blocked storage means the defaults.
const LIST_KEY = `${BRAND.slug}:sites-list`;
function readPrefs(): { view: View; sort: Sort } {
  try {
    const saved = JSON.parse(localStorage.getItem(LIST_KEY) ?? '{}') as { view?: string; sort?: string };
    return { view: saved.view === 'list' ? 'list' : 'grid', sort: SORTS.find((s) => s.value === saved.sort)?.value ?? 'activity' };
  } catch {
    return { view: 'grid', sort: 'activity' };
  }
}

// The search and the filter live in the address, so going back to the list keeps them.
function readSearch(): { query: string; show: Show } {
  const params = new URLSearchParams(location.search);
  return { query: params.get('q') ?? '', show: FILTERS.find((f) => f.value === params.get('show'))?.value ?? 'all' };
}

/** Renaming a site; a new one has its own dialog. */
type SiteDialogState = { mode: 'rename'; site: ProjectDTO };

export function SitesPage() {
  const { sites, free, full, error, reload } = useSites();
  const [prefs, setPrefs] = useState(readPrefs);
  const [search, setSearch] = useState(readSearch);
  const [dialog, setDialog] = useState<SiteDialogState | null>(null);
  const [creating, setCreating] = useState(false);
  /** As it was when the button was pressed: the site added in the popup takes the place itself. */
  const [limited, setLimited] = useState(false);
  const [toArchive, setToArchive] = useState<ProjectDTO | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const savePrefs = (change: Partial<typeof prefs>) => {
    const next = { ...prefs, ...change };
    setPrefs(next);
    try {
      localStorage.setItem(LIST_KEY, JSON.stringify(next));
    } catch {
      // Kept until the page is closed.
    }
  };
  const find = (change: Partial<typeof search>) => {
    const next = { ...search, ...change };
    setSearch(next);
    const params = new URLSearchParams();
    if (next.query) params.set('q', next.query);
    if (next.show !== 'all') params.set('show', next.show);
    const query = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}`);
  };

  const create = () => {
    setLimited(full);
    setCreating(true);
  };

  const archive = async (site: ProjectDTO) => {
    setToArchive(null);
    setActionError(null);
    try {
      await api('PATCH', `/projects/${site.id}`, { archived: true });
      toast.success(`${site.name} archived`);
    } catch (err) {
      setActionError(errorText(err, 'Could not archive the site'));
    }
    await reload();
  };

  const active = sites?.filter((s) => !s.archivedAt) ?? [];
  // Each control shows once it has something to do, and what is not on screen does not count.
  const several = active.length > 1;
  const mixed = active.some((s) => s.role === 'owner') && active.some((s) => s.role !== 'owner');
  const show = mixed ? search.show : 'all';
  const view = several ? prefs.view : 'grid';
  const words = several ? search.query.trim().toLowerCase() : '';
  const visible = active
    .filter((s) => FILTERS.find((f) => f.value === show)!.has(s))
    .filter((s) => !words || [s.name, ...s.allowedHosts].some((text) => text.toLowerCase().includes(words)))
    .sort(COMPARE[prefs.sort]);

  const menu = (site: ProjectDTO) => <SiteMenu site={site} onRename={() => setDialog({ mode: 'rename', site })} onArchive={() => setToArchive(site)} />;

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title="Sites"
        action={
          active.length > 0 && (
            <Button size="lg" onClick={create}>
              <AddIcon />
              New site
            </Button>
          )
        }
      />
      {/* Free sites do not use the extension. */}
      {!free && <ExtensionUpdate />}
      {(actionError ?? error) && <ErrorText>{actionError ?? error}</ErrorText>}
      {sites === null ? (
        !error && <CardsSkeleton />
      ) : active.length === 0 ? (
        <FirstSite onCreate={create} />
      ) : (
        <>
          {several && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  aria-label="Search sites"
                  placeholder="Search sites"
                  className="pl-8"
                  value={search.query}
                  onChange={(e) => find({ query: e.target.value })}
                />
              </div>
              {mixed && (
                <ToggleGroup aria-label="Show" spacing={1} value={[show]} onValueChange={([value]) => value && find({ show: value as Show })}>
                  {FILTERS.map((f) => (
                    <ToggleGroupItem key={f.value} value={f.value}>
                      {f.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
              <div className="ml-auto flex items-center gap-2">
                <Select items={SORTS} value={prefs.sort} onValueChange={(sort) => sort && savePrefs({ sort })}>
                  <SelectTrigger aria-label="Sort by">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SORTS.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <ToggleGroup aria-label="View" variant="outline" spacing={0} value={[prefs.view]} onValueChange={([value]) => value && savePrefs({ view: value as View })}>
                  <ToggleGroupItem value="grid" aria-label="Grid" title="Grid">
                    <LayoutGridIcon />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="list" aria-label="List" title="List">
                    <ListIcon />
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>
          )}

          {visible.length === 0 ? (
            <EmptyState
              icon={<SearchXIcon />}
              title={`Nothing found for “${search.query.trim()}”`}
              action={
                <Button variant="outline" onClick={() => find({ query: '', show: 'all' })}>
                  Show all sites
                </Button>
              }
            >
              Search looks at names and addresses.
            </EmptyState>
          ) : view === 'grid' ? (
            <div className={SITE_GRID}>
              {visible.map((site) => (
                <SiteCard key={site.id} site={site} menu={menu(site)} />
              ))}
            </div>
          ) : (
            <SiteTable sites={visible} menu={menu} />
          )}
        </>
      )}

      <SiteDialog state={dialog} onClose={() => setDialog(null)} />
      <NewSiteDialog open={creating && !limited} onClose={() => setCreating(false)} />
      <SiteLimitDialog open={creating && limited} onClose={() => setCreating(false)} />

      <AlertDialog open={toArchive !== null} onOpenChange={(open) => !open && setToArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {toArchive?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The widget turns off on the staging site, for everyone with the link too. You can restore the site from Archive within {ARCHIVE_KEPT_DAYS} days. After that it is deleted with its comments and files.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => toArchive && archive(toArchive)}>
              Archive site
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function SiteMenu({ site, onRename, onArchive }: { site: ProjectDTO; onRename: () => void; onArchive: () => void }) {
  const host = site.allowedHosts[0];
  const manages = canManage(site.role);
  // Until the widget runs there is nothing to open, and a member has no other actions.
  const ready = isInstalled(site);
  if (!ready && !manages) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${site.name}`} />}>
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {ready && host && (
          <DropdownMenuItem render={<a href={siteUrl(site)} target="_blank" rel="noopener" />}>
            <ExternalLinkIcon />
            Open site
          </DropdownMenuItem>
        )}
        {manages && (
          <DropdownMenuItem onClick={onRename}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
        )}
        {site.role === 'owner' && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onArchive}>
              <ArchiveIcon />
              Archive
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SiteTable({ sites, menu }: { sites: ProjectDTO[]; menu: (site: ProjectDTO) => React.ReactNode }) {
  return (
    <Card className="overflow-hidden py-0">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Site</TableHead>
            <TableHead>URL address</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Last comment</TableHead>
            <TableHead className="w-12 pr-4">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sites.map((site) => (
            <TableRow key={site.id}>
              <TableCell className="pl-4">
                <span className="flex items-center gap-3">
                  <SitePreview site={site} className="aspect-[1200/630] h-8 flex-none rounded-md ring-1 ring-border" />
                  <AppLink
                    to={`/projects/${site.id}`}
                    className={cn('max-w-64 truncate font-medium', ROW_LINK)}
                  >
                    {site.name}
                  </AppLink>
                  <SiteMarks site={site} />
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground" title={site.allowedHosts.join(', ')}>
                <SiteHost site={site} />
              </TableCell>
              <TableCell className="text-muted-foreground">
                {/* What there is to do is a link to it: the open comments, or the setup. */}
                {site.openComments > 0 || (canManage(site.role) && !isInstalled(site)) ? (
                  <AppLink to={`/projects/${site.id}`} className={ROW_LINK}>
                    <SiteStatus site={site} />
                  </AppLink>
                ) : (
                  <SiteStatus site={site} />
                )}
              </TableCell>
              <TableCell className="text-muted-foreground" title={site.lastCommentAt ? formatDateTime(site.lastCommentAt) : undefined}>
                {site.lastCommentAt ? formatRelative(site.lastCommentAt) : 'None'}
              </TableCell>
              <TableCell className="pr-4 text-right">{menu(site)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function SiteDialog({ state, onClose }: { state: SiteDialogState | null; onClose: () => void }) {
  const { reload } = useSites();
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!state) return;
    setName(state.site.name);
    setError(null);
  }, [state]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    if (!state || !next) return;
    setSaving(true);
    setError(null);
    try {
      if (next !== state.site.name) await api('PATCH', `/projects/${state.site.id}`, { name: next });
      onClose();
      await reload();
      toast.success('Site renamed');
    } catch (err) {
      setError(errorText(err, 'Could not save the site'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Rename site</DialogTitle>
            <DialogDescription>Only the name changes. The link and the comments stay.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="site-name">Site name</Label>
            <Input id="site-name" required maxLength={120} placeholder="Acme website" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * No sites yet: an outline of the card the first site will get, in the place it will take, and an
 * arrow from the button to it.
 */
function FirstSite({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-col items-center gap-10 py-2 md:flex-row md:gap-0">
      <div className="w-full max-w-xs shrink-0 overflow-hidden rounded-2xl border-2 border-dashed bg-muted/40 md:w-80 md:max-w-none" aria-hidden="true">
        <div className="relative aspect-[1200/630] overflow-hidden border-b bg-accent">
          <DrawnPage />
          <span className="absolute bottom-3 left-3 flex h-7 min-w-7 items-center justify-center rounded-full rounded-bl-sm bg-primary/50 px-2 text-xs font-semibold text-primary-foreground tabular-nums ring-2 ring-background">
            3
          </span>
        </div>
        <div className="flex flex-col gap-0.5 px-4 py-3.5 text-muted-foreground">
          <p className="font-medium">Marketing website</p>
          <p className="text-sm">staging.your-site.com</p>
        </div>
      </div>
      <div className="flex flex-1 flex-col items-center text-center md:max-w-xl md:pl-12 lg:pl-16">
        <h2 className="text-xl font-semibold tracking-tight text-balance">Start by adding your first site</h2>
        <p className="mt-2 max-w-md text-balance text-muted-foreground">
          Add a site to collect comments on its pages.
        </p>
        <div className="relative mt-6">
          <DrawnArrow className="absolute top-1/2 right-full mr-4 hidden w-28 text-primary md:block lg:w-36" />
          <Button size="lg" onClick={onCreate}>
            <AddIcon />
            New site
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A hand-drawn arrow from the button back to the outline of the card. */
function DrawnArrow({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 50" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M116 6C92 40 42 47 8 24" />
      <path d="M13.5 35.8 8 24l12.9 1.1" />
    </svg>
  );
}
