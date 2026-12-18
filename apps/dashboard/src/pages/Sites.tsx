import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArchiveIcon, ExternalLinkIcon, LayoutGridIcon, ListIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, SearchIcon, SearchXIcon, Share2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import { normalizeHost, type ProjectDTO, type ProjectResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { navigate } from '../router';
import { AppLink } from '@/components/app-link';
import { WebsiteWithPin } from '@/components/illustrations';
import { CardsSkeleton, EmptyState, ErrorText, PageHeader } from '@/components/page';
import { SITE_GRID, SiteCard, SiteMarks, SiteStatus } from '@/components/site-card';
import { SitePreview } from '@/components/site-preview';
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
import { siteUrl } from '@/lib/install';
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
  { value: 'shared', label: 'Shared with me', has: (s) => s.role === 'member' },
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

/** Create and rename share one dialog. */
type SiteDialogState = { mode: 'create' } | { mode: 'rename'; site: ProjectDTO };

export function SitesPage() {
  const { sites, error, reload } = useSites();
  const [prefs, setPrefs] = useState(readPrefs);
  const [search, setSearch] = useState(readSearch);
  const [dialog, setDialog] = useState<SiteDialogState | null>(null);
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
  const words = search.query.trim().toLowerCase();
  const visible = active
    .filter((s) => FILTERS.find((f) => f.value === search.show)!.has(s))
    .filter((s) => !words || [s.name, ...s.allowedHosts].some((text) => text.toLowerCase().includes(words)))
    .sort(COMPARE[prefs.sort]);

  const menu = (site: ProjectDTO) => <SiteMenu site={site} onRename={() => setDialog({ mode: 'rename', site })} onArchive={() => setToArchive(site)} />;

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title="Sites"
        action={
          active.length > 0 && (
            <Button size="lg" onClick={() => setDialog({ mode: 'create' })}>
              <PlusIcon data-icon="inline-start" />
              New site
            </Button>
          )
        }
      />
      {(actionError ?? error) && <ErrorText>{actionError ?? error}</ErrorText>}
      {sites === null ? (
        !error && <CardsSkeleton />
      ) : active.length === 0 ? (
        <div className="flex min-h-[calc(100svh-12rem)] flex-col items-center justify-center py-8 text-center">
          <WebsiteWithPin className="w-56 sm:w-64" />
          <h2 className="mt-6 text-xl font-semibold tracking-tight">Add your first website</h2>
          <p className="mt-2 max-w-md text-balance text-muted-foreground">
            Put one line of code on the staging site, send your client the link, and their comments land here, pinned to the page.
          </p>
          <Button size="lg" className="mt-6" onClick={() => setDialog({ mode: 'create' })}>
            <PlusIcon data-icon="inline-start" />
            Add new website
          </Button>
        </div>
      ) : (
        <>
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
            <ToggleGroup aria-label="Show" spacing={1} value={[search.show]} onValueChange={([value]) => value && find({ show: value as Show })}>
              {FILTERS.map((f) => (
                <ToggleGroupItem key={f.value} value={f.value}>
                  {f.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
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

          {visible.length === 0 ? (
            <EmptyState
              icon={<SearchXIcon />}
              title={
                words ? `Nothing found for “${search.query.trim()}”` : search.show === 'mine' ? 'You have not added a site yet' : 'Nothing shared with you yet'
              }
              action={
                <Button variant="outline" onClick={() => find({ query: '', show: 'all' })}>
                  Show all sites
                </Button>
              }
            >
              {words
                ? 'Search looks at names and staging addresses.'
                : search.show === 'mine'
                  ? 'Sites you create with “New site” show up here.'
                  : 'When someone invites you to their site, it shows up here.'}
            </EmptyState>
          ) : prefs.view === 'grid' ? (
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

      <AlertDialog open={toArchive !== null} onOpenChange={(open) => !open && setToArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {toArchive?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The widget turns off on the staging site, for your client too. Comments are kept, and you can restore the site from Archive.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => toArchive && archive(toArchive)}>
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
  const owner = site.role === 'owner';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${site.name}`} />}>
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {host && (
          <DropdownMenuItem render={<a href={siteUrl(host)} target="_blank" rel="noopener" />}>
            <ExternalLinkIcon />
            Open site
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => navigate(`/projects/${site.id}/links`)}>
          <Share2Icon />
          Share
        </DropdownMenuItem>
        {owner && (
          <>
            <DropdownMenuItem onClick={onRename}>
              <PencilIcon />
              Rename
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onArchive}>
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
            <TableHead>Staging address</TableHead>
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
                  <SitePreview site={site} className="h-9 w-14 flex-none rounded-md ring-1 ring-border" />
                  <AppLink
                    to={`/projects/${site.id}`}
                    className="max-w-64 truncate rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {site.name}
                  </AppLink>
                  <SiteMarks site={site} />
                </span>
              </TableCell>
              <TableCell className="text-muted-foreground" title={site.allowedHosts.join(', ')}>
                {site.allowedHosts[0] ?? 'None'}
                {site.allowedHosts.length > 1 && ` +${site.allowedHosts.length - 1}`}
              </TableCell>
              <TableCell className="text-muted-foreground">
                <SiteStatus site={site} />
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
  const [host, setHost] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The last one stays on screen while the dialog closes.
  const last = useRef(state);
  if (state) last.current = state;
  const renaming = last.current?.mode === 'rename';

  useEffect(() => {
    if (!state) return;
    setName(state.mode === 'rename' ? state.site.name : '');
    setHost('');
    setError(null);
  }, [state]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    if (!state || !next) return;
    setSaving(true);
    setError(null);
    try {
      if (state.mode === 'create') {
        const address = normalizeHost(host);
        const { project } = await api<ProjectResponse>('POST', '/projects', { name: next, ...(address ? { allowedHosts: [address] } : {}) });
        onClose();
        navigate(`/projects/${project.id}`);
      } else {
        if (next !== state.site.name) await api('PATCH', `/projects/${state.site.id}`, { name: next });
        onClose();
        await reload();
        toast.success('Site renamed');
      }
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
            <DialogTitle>{renaming ? 'Rename site' : 'New site'}</DialogTitle>
            <DialogDescription>
              {renaming ? 'Only the name changes. The link and the comments stay.' : 'One site in Stagepin for each website you review.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="site-name">Site name</Label>
            <Input id="site-name" required maxLength={120} placeholder="Acme website" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          {!renaming && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="site-host">
                Staging address <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="site-host"
                maxLength={300}
                placeholder="acme.webflow.io"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="site-host-hint"
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
              <p id="site-host-hint" className="text-sm text-muted-foreground">
                Comments work only on this address, never on the live site.
              </p>
            </div>
          )}
          {error && <ErrorText>{error}</ErrorText>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {renaming ? 'Save' : 'Create site'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
