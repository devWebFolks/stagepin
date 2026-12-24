import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  CheckCheckIcon,
  CircleCheckIcon,
  CircleIcon,
  ContrastIcon,
  CopyIcon,
  KanbanIcon,
  ListIcon,
  MessageSquareIcon,
  RotateCcwIcon,
  SearchIcon,
  SearchXIcon,
  Share2Icon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import { isWebUrl, siteLink } from '@stagepin/shared/links';
import { pageLabel, pagePathOf } from '@stagepin/shared/page';
import type {
  MarkReadInput,
  ProjectCommentRow,
  ProjectCommentsResponse,
  ProjectDTO,
  UpdateProjectCommentInput,
} from '@stagepin/shared/schemas';
import { api, load } from '../api';
import { BASE } from '../router';
import { Extras, EnvironmentLine, PageFilterLink, StatusCell, StatusIcon, Thumbnail, UnreadDot } from './comment-parts';
import { CopyForAi, useAiExport } from './ai-export';
import { CommentBoard } from './comment-board';
import { CommentSheet } from './comment-sheet';
import { DeleteComments } from './delete-comments';
import { EmptyState, ErrorText, TableSkeleton } from '@/components/page';
import { useChunks } from '@/components/show-more';
import { RowAction } from '@/components/row-action';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { changeTo, STATUS_LABELS, statusOf, STATUSES, type Status } from '@/lib/comment-status';
import { errorText } from '@/lib/errors';
import { formatDateTime, formatRelative } from '@/lib/format';
import { isInstalled } from '@/lib/install';
import { useKept } from '@/lib/kept';
import { useLive } from '@/lib/live';
import type { SiteCounts } from '@/lib/sites';
import { cn } from '@/lib/utils';
import { PersonAvatar } from '@/components/person-avatar';

type View = 'list' | 'board';
/** An empty page or search means all comments. The board shows every status, so `status` is for the list. */
type Filters = { view: View; status: 'all' | Status; page: string; q: string };
const DEFAULTS: Filters = { view: 'list', status: 'all', page: '', q: '' };

/** Whether a comment has the search words in its text, author, email, page or number. */
function found(r: ProjectCommentRow, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [r.body, r.authorName, r.authorEmail ?? '', r.pagePath, pageLabel(r.pagePath), `#${r.number}`].join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
}

/** The view this person used last, for projects opened without one in the address. */
const VIEW_KEY = `${BRAND.slug}:comments-view`;
function lastView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'list';
  } catch {
    return 'list';
  }
}
function rememberView(view: View) {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Storage can be blocked; the address still keeps the view.
  }
}

/** The most comments the API changes in one request. */
const BULK_LIMIT = 200;

// Filters live in the address, so going back or sharing the page keeps them.
function readFilters(): Filters {
  const params = new URLSearchParams(location.search);
  const status = params.get('status') as Status;
  const view = params.get('view');
  const page = params.get('page');
  return {
    view: view === 'board' || view === 'list' ? view : lastView(),
    status: STATUSES.includes(status) ? status : DEFAULTS.status,
    page: page ? pagePathOf(page) : DEFAULTS.page,
    q: params.get('q') ?? '',
  };
}

function writeFilters(filters: Filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    // The view is always said, so that a shared address looks the same to everyone.
    if (key === 'view' || value !== DEFAULTS[key as keyof Filters]) params.set(key, value);
  }
  const query = params.toString();
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}`);
}

const plural = (n: number) => `${n} ${n === 1 ? 'comment' : 'comments'}`;

/**
 * The staging page at the comment's pin, through the site's link, so the widget knows who
 * comes. Null for an address that is not a web page.
 */
function pinUrl(project: ProjectDTO, r: ProjectCommentRow): string | null {
  if (!isWebUrl(r.pageUrl)) return null;
  const url = new URL(r.pageUrl);
  url.hash = `${BRAND.slug}-${r.number}`;
  return project.linkToken ? siteLink(location.origin + BASE, project.linkToken, url.href) : url.href;
}

type CommentsProps = {
  project: ProjectDTO;
  onShare: () => void;
  /** Told how many comments are open and unread, for the sidebar. */
  onCounts: (counts: SiteCounts) => void;
};

export function Comments({ project, onShare, onCounts }: CommentsProps) {
  const path = `/projects/${project.id}/comments`;
  const [rows, setRows] = useKept<ProjectCommentRow[]>(path);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(readFilters);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ProjectCommentRow[] | null>(null);
  // Where the open comment was in the list, for stepping on after it was resolved out of it.
  const lastIndex = useRef(0);

  const loadRows = () =>
    load<ProjectCommentsResponse>(path)
      .then((d) => setRows(d.comments))
      .catch((err) => setError(errorText(err, 'Could not load comments')));

  useEffect(() => {
    void loadRows();
  }, [project.id]);

  // What clients and teammates do on the site shows up here without a reload.
  useLive(async () => {
    const { comments } = await api<ProjectCommentsResponse>('GET', path);
    return () => {
      if (rows === null) setError(null);
      setRows(comments);
    };
  });

  useEffect(() => {
    if (rows) onCounts({ openComments: rows.filter((r) => r.status === 'open').length, unread: rows.filter((r) => r.unread).length });
  }, [rows]);

  const latest = useRef(rows);
  latest.current = rows;
  /** Without an id, everything on the site. Shown at once, and again when saved: a refresh may have come in between. */
  const markRead = (input: MarkReadInput) => {
    const show = () =>
      latest.current && setRows(latest.current.map((r) => (r.unread && ('all' in input || r.id === input.id) ? { ...r, unread: false, newReplies: 0 } : r)));
    show();
    api('POST', `/projects/${project.id}/comments/read`, input)
      .then(show)
      .catch((err) => 'all' in input && setError(errorText(err, 'Could not mark the comments as read')));
  };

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
          ? change.inReview
            ? 'in work'
            : 'reopened'
          : change.inReview
            ? 'in work'
            : 'moved back to open';
    // Resolving again would not bring back who resolved it and when, so a reopen has no undo.
    const undo = async () => {
      const working = targets.filter((r) => r.inReview);
      const others = targets.filter((r) => !r.inReview);
      const back: UpdateProjectCommentInput = change.status === 'resolved' ? { status: 'open' } : { inReview: false };
      if (others.length > 0 && !(await update(others.map((r) => r.id), back))) return;
      if (working.length > 0) await update(working.map((r) => r.id), { ...back, inReview: true });
    };
    toast.success(
      `${what} ${done}`,
      change.status === 'open' ? undefined : { action: { label: 'Undo', onClick: () => void undo() } },
    );
  };

  /** For good, after the dialog has asked. Throws when it fails, so the dialog can say why. */
  const remove = async (targets: ProjectCommentRow[]) => {
    const ids = targets.map((r) => r.id);
    for (let i = 0; i < ids.length; i += BULK_LIMIT) {
      const body = { ids: ids.slice(i, i + BULK_LIMIT) };
      setRows((await api<ProjectCommentsResponse>('POST', `/projects/${project.id}/comments/delete`, body)).comments);
    }
    setSelected(new Set());
    if (openId && ids.includes(openId)) setOpenId(null);
    toast.success(targets.length === 1 ? `Comment #${targets[0]?.number} deleted` : `${plural(targets.length)} deleted`);
  };

  const matches = (rows ?? []).filter((r) => (!filters.page || r.pagePath === filters.page) && found(r, filters.q));
  const visible = filters.status === 'all' ? matches : matches.filter((r) => statusOf(r) === filters.status);
  const ai = useAiExport(project);
  const { limit, more } = useChunks(visible.length, JSON.stringify(filters));

  if (rows === null) return error ? <ErrorText>{error}</ErrorText> : <TableSkeleton />;
  if (rows.length === 0) {
    return (
      <EmptyState icon={<MessageSquareIcon />} title="No comments yet">
        <p>
          {project.archivedAt
            ? 'Nobody commented before this site was archived.'
            : isInstalled(project)
              ? 'The widget is on the site. Share the link with your reviewers, or open the site and leave the first comment.'
              : 'The widget is not on the site yet. The owner can add it in Installation.'}
        </p>
        {!project.archivedAt && isInstalled(project) && (
          <Button variant="outline" className="mt-4" onClick={onShare}>
            <Share2Icon data-icon="inline-start" />
            Get the link
          </Button>
        )}
      </EmptyState>
    );
  }

  const chosen = visible.filter((r) => selected.has(r.id));
  // A selection may hold every status; each action takes the comments it can change.
  const toResolve = chosen.filter((r) => r.status === 'open');
  const toStart = toResolve.filter((r) => !r.inReview);
  const board = filters.view === 'board';
  const narrowed = filters.page !== '' || filters.q.trim() !== '';
  const pickPage = (page: string) => filter({ page });

  const openRow = rows.find((r) => r.id === openId) ?? null;
  // Stepping through the open comment's neighbours: the list, or its column of the board.
  const around = board && openRow ? matches.filter((r) => statusOf(r) === statusOf(openRow)) : visible;
  const openIndex = openRow ? around.findIndex((r) => r.id === openRow.id) : -1;
  if (openIndex >= 0) lastIndex.current = openIndex;
  const previous = around[(openIndex >= 0 ? openIndex : lastIndex.current) - 1]?.id ?? null;
  const next = around[openIndex >= 0 ? openIndex + 1 : lastIndex.current]?.id ?? null;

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
        {!board && (
          <ToggleGroup
            aria-label="Status"
            variant="outline"
            spacing={0}
            value={[filters.status]}
            // Pressing the active one again would clear it; one status is always on.
            onValueChange={([value]) => value && filter({ status: value as Filters['status'] })}
          >
            <ToggleGroupItem value="all">
              All
              <span className="font-normal text-muted-foreground tabular-nums">{matches.length}</span>
            </ToggleGroupItem>
            {STATUSES.map((status) => (
              <ToggleGroupItem key={status} value={status}>
                <StatusIcon status={status} />
                {STATUS_LABELS[status]}
                <span className="font-normal text-muted-foreground tabular-nums">{matches.filter((r) => statusOf(r) === status).length}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <div className="relative w-full sm:w-auto sm:min-w-44 sm:max-w-72 sm:flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search comments"
            placeholder="Search comments, people, pages"
            className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
            value={filters.q}
            onChange={(e) => filter({ q: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && filters.q) {
                e.stopPropagation();
                filter({ q: '' });
              }
            }}
          />
          {filters.q && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear search"
              className="absolute top-1/2 right-1.5 -translate-y-1/2"
              onClick={() => filter({ q: '' })}
            >
              <XIcon />
            </Button>
          )}
        </div>
        {filters.page && (
          <Badge variant="secondary" className="h-8 gap-1 rounded-lg pr-1 pl-2.5 text-sm font-normal">
            Page: <span className="max-w-48 truncate font-mono">{pageLabel(filters.page)}</span>
            <Button variant="ghost" size="icon-xs" aria-label={`Show all pages, not only ${pageLabel(filters.page)}`} onClick={() => filter({ page: '' })}>
              <XIcon />
            </Button>
          </Badge>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {rows.some((r) => r.unread) && (
            <RowAction label="Mark all as read" hint="Mark all as read" disabled={false} onClick={() => markRead({ all: true })}>
              <CheckCheckIcon />
            </RowAction>
          )}
          {/* What waits for work: those in work are taken already. */}
          {(board || filters.status === 'open' || filters.status === 'all') && <CopyForAi project={project} rows={matches.filter((r) => statusOf(r) === 'open')} />}
          <ToggleGroup
            aria-label="View"
            variant="outline"
            spacing={0}
            value={[filters.view]}
            onValueChange={([value]) => {
              if (!value) return;
              rememberView(value as View);
              filter({ view: value as View });
            }}
          >
            <ToggleGroupItem value="list">
              <ListIcon data-icon="inline-start" />
              List
            </ToggleGroupItem>
            <ToggleGroupItem value="board">
              <KanbanIcon data-icon="inline-start" />
              Board
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      {board && matches.length > 0 ? (
        <CommentBoard
          projectId={project.id}
          rows={matches}
          listKey={`${filters.page} ${filters.q}`}
          openId={openId}
          busy={busy}
          onOpen={setOpenId}
          onMove={(row, to) => act([row], changeTo(row, to))}
          onDelete={(row) => setToDelete([row])}
          onPage={pickPage}
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={narrowed ? <SearchXIcon /> : filters.status === 'open' ? <CircleCheckIcon /> : filters.status === 'review' ? <ContrastIcon /> : <MessageSquareIcon />}
          title={narrowed ? 'No comments match these filters' : filters.status === 'review' ? 'Nothing in work' : `No ${filters.status} comments`}
        >
          {!narrowed && filters.status === 'review' && <p>When you start on a comment, mark it as in work, so that everyone sees someone is on it.</p>}
          {narrowed && (
            <Button variant="outline" className="mt-2" onClick={() => filter({ page: '', q: '' })}>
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
                <TableHead>Status</TableHead>
                <TableHead>Author</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.slice(0, limit).map((r) => (
                <TableRow
                  key={r.id}
                  tabIndex={0}
                  aria-label={`Open comment ${r.number}${r.unread ? ', unread' : ''}`}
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
                        <p className={cn('line-clamp-2 break-words', r.unread && 'font-semibold', r.status === 'resolved' && 'text-muted-foreground')}>
                          {r.unread && <UnreadDot className="mr-2 inline-block align-middle" />}
                          {r.body}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                          <PageFilterLink path={r.pagePath} onPick={pickPage} />
                          <EnvironmentLine row={r} />
                          <Extras row={r} />
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <StatusCell row={r} />
                  </TableCell>
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <PersonAvatar name={r.authorName} src={r.authorAvatar} className="size-6" />
                      <span className="truncate" title={r.authorEmail ?? undefined}>
                        {r.authorName}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground" title={formatDateTime(r.createdAt)}>
                    {formatRelative(r.createdAt)}
                  </TableCell>
                  <TableCell className="pr-4" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {r.status === 'open' && (
                        <RowAction
                          label={r.inReview ? `Move comment ${r.number} back to open` : `Mark comment ${r.number} as in work`}
                          hint={r.inReview ? 'Back to open' : 'Mark as in work'}
                          disabled={busy}
                          onClick={() => act([r], { inReview: !r.inReview })}
                        >
                          {r.inReview ? <CircleIcon /> : <ContrastIcon />}
                        </RowAction>
                      )}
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
                      <RowAction label={`Delete comment ${r.number}`} hint="Delete" disabled={busy} onClick={() => setToDelete([r])}>
                        <Trash2Icon />
                      </RowAction>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      {!board && more}

      {chosen.length > 0 && (
        // Over the page rather than in it, so the list does not move under the pointer.
        <div
          role="toolbar"
          aria-label="Selected comments"
          className="fixed bottom-6 left-1/2 z-20 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border bg-popover p-2 pl-4 text-sm text-popover-foreground shadow-lg"
        >
          <span className="mr-2 tabular-nums" role="status">
            {chosen.length} selected
          </span>
          {toResolve.length > 0 ? (
            <Button size="sm" disabled={busy} onClick={() => act(toResolve, { status: 'resolved' })}>
              <CircleCheckIcon data-icon="inline-start" />
              Resolve {toResolve.length}
            </Button>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => act(chosen, { status: 'open' })}>
              <RotateCcwIcon data-icon="inline-start" />
              Reopen {chosen.length}
            </Button>
          )}
          {toStart.length > 0 ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(toStart, { inReview: true })}>
              <ContrastIcon data-icon="inline-start" />
              Mark as in work
            </Button>
          ) : (
            toResolve.length > 0 && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(toResolve, { inReview: false })}>
                <CircleIcon data-icon="inline-start" />
                Back to open
              </Button>
            )
          )}
          {toResolve.length > 0 && (
            <Button size="sm" variant="outline" disabled={ai.busy} onClick={() => void ai.copy(toResolve)}>
              <CopyIcon data-icon="inline-start" />
              Copy for AI
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setToDelete(chosen)}>
            <Trash2Icon data-icon="inline-start" />
            Delete {chosen.length}
          </Button>
          <RowAction label="Clear selection" hint="Clear selection" disabled={busy} onClick={() => setSelected(new Set())}>
            <XIcon />
          </RowAction>
        </div>
      )}

      <CommentSheet
        projectId={project.id}
        row={openRow}
        url={openRow && pinUrl(project, openRow)}
        previous={previous}
        next={next}
        busy={busy}
        onOpen={setOpenId}
        onUpdate={(change) => openRow && act([openRow], change)}
        onRead={(id, until) => markRead({ id, until })}
        onDelete={() => openRow && setToDelete([openRow])}
        onClose={() => setOpenId(null)}
      />
      <DeleteComments rows={toDelete} onDelete={remove} onClose={() => setToDelete(null)} />
    </div>
  );
}
