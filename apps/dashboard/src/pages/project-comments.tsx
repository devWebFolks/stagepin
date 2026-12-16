import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  EyeIcon,
  EyeOffIcon,
  LayersIcon,
  MessageSquareIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchXIcon,
  Share2Icon,
  XIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type {
  ProjectCommentRow,
  ProjectCommentsResponse,
  ProjectDTO,
  UpdateProjectCommentInput,
  VersionDTO,
  VersionsResponse,
} from '@stagepin/shared/schemas';
import { api } from '../api';
import { EnvironmentLine, InReviewLine, ResolvedLine, StatusBadges, Thumbnail } from './comment-parts';
import { CommentSheet } from './comment-sheet';
import { NextRoundDialog } from './next-round-dialog';
import { EmptyState, ErrorText, TableSkeleton } from '@/components/page';
import { RowAction } from '@/components/row-action';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { errorText } from '@/lib/errors';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useLive } from '@/lib/live';
import { markSeen } from '@/lib/seen';
import { PersonAvatar } from '@/components/person-avatar';

const STATUSES = ['open', 'review', 'resolved', 'archived'] as const;
type Status = (typeof STATUSES)[number];
const STATUS_LABELS: Record<Status, string> = { open: 'Open', review: 'In review', resolved: 'Resolved', archived: 'Archived' };

/** Empty page and author mean all of them. Round: the current one, all, or one by number. */
type Filters = { status: Status; page: string; author: string; round: string };
const DEFAULTS: Filters = { status: 'open', page: '', author: '', round: 'current' };
const ALL = 'all';
/** The most comments the API changes in one request. */
const BULK_LIMIT = 200;

// Filters live in the address, so going back or sharing the page keeps them.
function readFilters(): Filters {
  const params = new URLSearchParams(location.search);
  const status = params.get('status') as Status;
  return {
    status: STATUSES.includes(status) ? status : DEFAULTS.status,
    page: params.get('page') ?? '',
    author: params.get('author') ?? '',
    round: params.get('round') ?? DEFAULTS.round,
  };
}

function writeFilters(filters: Filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== DEFAULTS[key as keyof Filters]) params.set(key, value);
  }
  const query = params.toString();
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}`);
}

const statusOf = (r: ProjectCommentRow): Status => (r.archivedAt ? 'archived' : r.inReview ? 'review' : r.status);
const plural = (n: number) => `${n} ${n === 1 ? 'comment' : 'comments'}`;

/**
 * The staging page at the comment's pin. A comment of an earlier round opens that
 * round in the widget, read only.
 */
function pinUrl(r: ProjectCommentRow, current: number | undefined): string {
  const url = new URL(r.pageUrl);
  if (r.versionNumber !== undefined && current !== undefined && r.versionNumber !== current) {
    url.searchParams.set(`${BRAND.slug}-version`, String(r.versionNumber));
  }
  url.hash = `${BRAND.slug}-${r.number}`;
  return url.toString();
}

export function Comments({ project, onShare }: { project: ProjectDTO; onShare: () => void }) {
  const [rows, setRows] = useState<ProjectCommentRow[] | null>(null);
  const [versions, setVersions] = useState<VersionDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(readFilters);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [nextRound, setNextRound] = useState(false);
  // Where the open comment was in the list, for stepping on after it was resolved out of it.
  const lastIndex = useRef(0);

  const loadRows = () =>
    api<ProjectCommentsResponse>('GET', `/projects/${project.id}/comments`)
      .then((d) => {
        setRows(d.comments);
        markSeen(project.id);
      })
      .catch((err) => setError(errorText(err, 'Could not load comments')));
  const loadVersions = () => api<VersionsResponse>('GET', `/projects/${project.id}/versions`).then((d) => setVersions(d.versions));

  useEffect(() => {
    void loadRows();
    loadVersions().catch(() => setVersions([]));
  }, [project.id]);

  // What clients and teammates do on the site shows up here without a reload.
  useLive(async () => {
    const [comments, rounds] = await Promise.all([
      api<ProjectCommentsResponse>('GET', `/projects/${project.id}/comments`),
      api<VersionsResponse>('GET', `/projects/${project.id}/versions`),
    ]);
    return () => {
      if (rows === null) setError(null);
      setRows(comments.comments);
      setVersions(rounds.versions);
      markSeen(project.id);
    };
  });

  const filter = (change: Partial<Filters>) => {
    const next = { ...filters, ...change };
    setFilters(next);
    writeFilters(next);
    setSelected(new Set());
  };

  const update = async (ids: string[], change: UpdateProjectCommentInput): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      for (let i = 0; i < ids.length; i += BULK_LIMIT) {
        const body = { ids: ids.slice(i, i + BULK_LIMIT), ...change };
        setRows((await api<ProjectCommentsResponse>('PATCH', `/projects/${project.id}/comments`, body)).comments);
      }
      setSelected(new Set());
      // The number of open comments per round changed with it.
      void loadVersions().catch(() => undefined);
      return true;
    } catch (err) {
      setError(errorText(err, 'Could not update the comments'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Applies a change and says what happened, with a way back. */
  const act = async (targets: ProjectCommentRow[], change: UpdateProjectCommentInput) => {
    const [first] = targets;
    if (!first || !(await update(targets.map((r) => r.id), change))) return;
    const what = targets.length === 1 ? `Comment #${first.number}` : plural(targets.length);
    const done =
      change.status === 'resolved'
        ? 'resolved'
        : change.status === 'open'
          ? 'reopened'
          : change.inReview !== undefined
            ? change.inReview
              ? 'in review'
              : 'back to open'
            : change.archived
              ? 'archived'
              : 'restored';
    // Reopening moves a comment into the current round, which cannot be taken back.
    const undo: UpdateProjectCommentInput | null =
      change.status === 'open'
        ? null
        : change.status === 'resolved'
          ? // The selection is from one tab, so all of it was in review or none of it.
            { status: 'open', ...(first.inReview ? { inReview: true } : {}) }
          : change.inReview !== undefined
            ? { inReview: !change.inReview }
            : { archived: !change.archived };
    toast.success(
      `${what} ${done}`,
      undo ? { action: { label: 'Undo', onClick: () => void update(targets.map((r) => r.id), undo) } } : undefined,
    );
  };

  if (rows === null || versions === null) return error ? <ErrorText>{error}</ErrorText> : <TableSkeleton />;
  if (rows.length === 0) {
    return (
      <EmptyState icon={<MessageSquareIcon />} title="No comments yet">
        <p>The widget is on the site. Send the link to your client, or open the site and leave the first comment.</p>
        {!project.archivedAt && (
          <Button variant="outline" className="mt-4" onClick={onShare}>
            <Share2Icon data-icon="inline-start" />
            Get the link
          </Button>
        )}
      </EmptyState>
    );
  }

  const current = versions[0];
  const round = filters.round === 'current' ? current : versions.find((v) => String(v.number) === filters.round);
  const inRound = rows.filter((r) => filters.round === ALL || r.versionNumber === round?.number);
  const matches = inRound.filter(
    (r) => (!filters.page || r.pagePath === filters.page) && (!filters.author || r.authorName === filters.author),
  );
  const visible = matches.filter((r) => statusOf(r) === filters.status);
  const chosen = visible.filter((r) => selected.has(r.id));
  const narrowed = filters.page !== '' || filters.author !== '';

  const openRow = rows.find((r) => r.id === openId) ?? null;
  const openIndex = openRow ? visible.findIndex((r) => r.id === openRow.id) : -1;
  if (openIndex >= 0) lastIndex.current = openIndex;
  const previous = visible[(openIndex >= 0 ? openIndex : lastIndex.current) - 1]?.id ?? null;
  const next = visible[openIndex >= 0 ? openIndex + 1 : lastIndex.current]?.id ?? null;

  const toggle = (id: string, on: boolean) => {
    const ids = new Set(selected);
    if (on) ids.add(id);
    else ids.delete(id);
    setSelected(ids);
  };

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          aria-label="Status"
          variant="outline"
          spacing={0}
          value={[filters.status]}
          // Pressing the active one again would clear it; one status is always on.
          onValueChange={([value]) => value && filter({ status: value as Status })}
        >
          {STATUSES.map((status) => (
            <ToggleGroupItem key={status} value={status}>
              {STATUS_LABELS[status]}
              <span className="font-normal text-muted-foreground tabular-nums">{matches.filter((r) => statusOf(r) === status).length}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FilterSelect label="Page" all="All pages" values={inRound.map((r) => r.pagePath)} value={filters.page} onChange={(page) => filter({ page })} />
        <FilterSelect label="Author" all="All authors" values={inRound.map((r) => r.authorName)} value={filters.author} onChange={(author) => filter({ author })} />
        {current && (
          <RoundMenu
            versions={versions}
            value={filters.round}
            label={filters.round === ALL ? 'All rounds' : (round?.name ?? 'Round')}
            onChange={(value) => filter({ round: value })}
            onNext={() => setNextRound(true)}
          />
        )}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={narrowed ? <SearchXIcon /> : filters.status === 'open' ? <CircleCheckIcon /> : filters.status === 'review' ? <EyeIcon /> : <ArchiveIcon />}
          title={narrowed ? 'No comments match these filters' : filters.status === 'review' ? 'No comments in review here' : `No ${filters.status} comments here`}
        >
          {narrowed && (
            <Button variant="outline" className="mt-2" onClick={() => filter({ page: '', author: '' })}>
              Clear filters
            </Button>
          )}
        </EmptyState>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10 pl-4">
                  <Checkbox
                    aria-label="Select all comments"
                    checked={chosen.length === visible.length}
                    indeterminate={chosen.length > 0 && chosen.length < visible.length}
                    onCheckedChange={(on) => setSelected(new Set(on ? visible.map((r) => r.id) : []))}
                  />
                </TableHead>
                <TableHead className="w-10">#</TableHead>
                <TableHead className="min-w-72">Comment</TableHead>
                <TableHead>Author</TableHead>
                {filters.status === 'archived' && <TableHead>Status</TableHead>}
                {filters.round === ALL && <TableHead>Round</TableHead>}
                <TableHead>Date</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r) => (
                <TableRow
                  key={r.id}
                  tabIndex={0}
                  aria-label={`Open comment ${r.number}`}
                  data-state={r.id === openId || selected.has(r.id) ? 'selected' : undefined}
                  className="cursor-pointer outline-none focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                  onClick={() => setOpenId(r.id)}
                  onKeyDown={(e: KeyboardEvent) => {
                    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                    e.preventDefault();
                    setOpenId(r.id);
                  }}
                >
                  <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      aria-label={`Select comment ${r.number}`}
                      checked={selected.has(r.id)}
                      onCheckedChange={(on) => toggle(r.id, on === true)}
                    />
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">{r.number}</TableCell>
                  <TableCell className="max-w-xl whitespace-normal">
                    <div className="flex items-center gap-3">
                      <Thumbnail projectId={project.id} row={r} />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 break-words">{r.body}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                          <span className="truncate font-mono">{r.pagePath}</span>
                          <EnvironmentLine row={r} />
                          <InReviewLine row={r} />
                          <ResolvedLine row={r} />
                          {r.replies > 0 && (
                            <span>
                              {r.replies} {r.replies === 1 ? 'reply' : 'replies'}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <PersonAvatar name={r.authorName} src={r.authorAvatar} className="size-6" />
                      <span className="truncate" title={r.authorEmail ?? undefined}>
                        {r.authorName}
                      </span>
                    </span>
                  </TableCell>
                  {filters.status === 'archived' && (
                    <TableCell>
                      <StatusBadges row={r} />
                    </TableCell>
                  )}
                  {filters.round === ALL && <TableCell className="text-muted-foreground">{r.versionName ?? '—'}</TableCell>}
                  <TableCell className="text-muted-foreground" title={formatDateTime(r.createdAt)}>
                    {formatRelative(r.createdAt)}
                  </TableCell>
                  <TableCell className="pr-4" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {!r.archivedAt && r.status === 'open' && (
                        <RowAction
                          label={r.inReview ? `Move comment ${r.number} back to open` : `Mark comment ${r.number} as in review`}
                          hint={r.inReview ? 'Back to open' : 'Mark as in review'}
                          disabled={busy}
                          onClick={() => act([r], { inReview: !r.inReview })}
                        >
                          {r.inReview ? <EyeOffIcon /> : <EyeIcon />}
                        </RowAction>
                      )}
                      {!r.archivedAt && (
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`${r.status === 'open' ? 'Resolve' : 'Reopen'} comment ${r.number}`}
                          disabled={busy}
                          onClick={() => act([r], { status: r.status === 'open' ? 'resolved' : 'open' })}
                        >
                          {r.status === 'open' ? <CircleCheckIcon data-icon="inline-start" /> : <RotateCcwIcon data-icon="inline-start" />}
                          {r.status === 'open' ? 'Resolve' : 'Reopen'}
                        </Button>
                      )}
                      <RowAction
                        label={`${r.archivedAt ? 'Restore' : 'Archive'} comment ${r.number}`}
                        hint={r.archivedAt ? 'Restore' : 'Archive'}
                        disabled={busy}
                        onClick={() => act([r], { archived: !r.archivedAt })}
                      >
                        {r.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                      </RowAction>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {chosen.length > 0 && (
        // Over the page rather than in it, so the list does not move under the pointer.
        <div
          role="toolbar"
          aria-label="Selected comments"
          className="fixed bottom-6 left-1/2 z-20 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl border bg-popover p-2 pl-4 text-sm text-popover-foreground shadow-lg"
        >
          <span className="mr-2 tabular-nums" role="status">
            {chosen.length} selected
          </span>
          {filters.status !== 'archived' && (
            <Button size="sm" disabled={busy} onClick={() => act(chosen, { status: filters.status === 'resolved' ? 'open' : 'resolved' })}>
              {filters.status === 'resolved' ? <RotateCcwIcon data-icon="inline-start" /> : <CircleCheckIcon data-icon="inline-start" />}
              {filters.status === 'resolved' ? 'Reopen' : 'Resolve'} {chosen.length}
            </Button>
          )}
          {(filters.status === 'open' || filters.status === 'review') && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(chosen, { inReview: filters.status === 'open' })}>
              {filters.status === 'open' ? <EyeIcon data-icon="inline-start" /> : <EyeOffIcon data-icon="inline-start" />}
              {filters.status === 'open' ? 'In review' : 'Back to open'}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act(chosen, { archived: filters.status !== 'archived' })}>
            {filters.status === 'archived' ? <ArchiveRestoreIcon data-icon="inline-start" /> : <ArchiveIcon data-icon="inline-start" />}
            {filters.status === 'archived' ? 'Restore' : 'Archive'} {chosen.length}
          </Button>
          <RowAction label="Clear selection" hint="Clear selection" disabled={busy} onClick={() => setSelected(new Set())}>
            <XIcon />
          </RowAction>
        </div>
      )}

      <CommentSheet
        projectId={project.id}
        row={openRow}
        url={openRow ? pinUrl(openRow, current?.number) : ''}
        previous={previous}
        next={next}
        busy={busy}
        onOpen={setOpenId}
        onUpdate={(change) => openRow && act([openRow], change)}
        onClose={() => setOpenId(null)}
      />

      {current && (
        <NextRoundDialog
          open={nextRound}
          projectId={project.id}
          current={current}
          onOpenChange={setNextRound}
          onCreated={(list) => {
            setVersions(list);
            filter({ round: 'current' });
            setNextRound(false);
            void loadRows();
            toast.success(`${list[0]?.name ?? 'Next round'} started`);
          }}
        />
      )}
    </div>
  );
}

type FilterSelectProps = { label: string; all: string; values: string[]; value: string; onChange: (value: string) => void };

/** One value or all of them. Left out while there is nothing to choose between. */
function FilterSelect({ label, all, values, value, onChange }: FilterSelectProps) {
  const options = [...new Set(value ? [...values, value] : values)].sort((a, b) => a.localeCompare(b));
  if (options.length < 2 && !value) return null;
  // Names come from people, so the "all" item is told apart by its position, not its text.
  const items = [{ value: '', label: all }, ...options.map((o) => ({ value: o, label: o }))];
  return (
    <Select items={items} value={value} onValueChange={(next) => onChange(next ?? '')}>
      <SelectTrigger aria-label={label} className="max-w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type RoundMenuProps = { versions: VersionDTO[]; value: string; label: string; onChange: (value: string) => void; onNext: () => void };

function RoundMenu({ versions, value, label, onChange, onNext }: RoundMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" className="sm:ml-auto" aria-label={`Round: ${label}`} />}>
        <LayersIcon data-icon="inline-start" />
        {label}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {versions.map((v, i) => (
            <DropdownMenuRadioItem key={v.number} closeOnClick value={i === 0 ? 'current' : String(v.number)}>
              <span className="truncate">{v.name}</span>
              <span className="text-xs text-muted-foreground">{i === 0 ? 'current' : 'team only'}</span>
            </DropdownMenuRadioItem>
          ))}
          {versions.length > 1 && (
            <DropdownMenuRadioItem closeOnClick value={ALL}>
              All rounds
            </DropdownMenuRadioItem>
          )}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onNext}>
          <PlusIcon />
          Start next round…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
