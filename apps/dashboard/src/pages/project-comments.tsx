import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  CircleCheckIcon,
  EyeIcon,
  EyeOffIcon,
  KanbanIcon,
  ListIcon,
  MessageSquareIcon,
  RotateCcwIcon,
  SearchXIcon,
  Share2Icon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import { pageLabel } from '@stagepin/shared/page';
import type {
  ProjectCommentRow,
  ProjectCommentsResponse,
  ProjectDTO,
  UpdateProjectCommentInput,
} from '@stagepin/shared/schemas';
import { api } from '../api';
import { EnvironmentLine, InReviewLine, ResolvedLine, Thumbnail } from './comment-parts';
import { CommentBoard } from './comment-board';
import { CommentSheet } from './comment-sheet';
import { DeleteComments } from './delete-comments';
import { EmptyState, ErrorText, TableSkeleton } from '@/components/page';
import { RowAction } from '@/components/row-action';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { changeTo, STATUS_LABELS, statusOf, STATUSES, type Status } from '@/lib/comment-status';
import { errorText } from '@/lib/errors';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useLive } from '@/lib/live';
import { markSeen } from '@/lib/seen';
import { PersonAvatar } from '@/components/person-avatar';

type View = 'list' | 'board';
/** Empty page and author mean all of them. The board shows every status, so `status` is for the list. */
type Filters = { view: View; status: Status; page: string; author: string };
const DEFAULTS: Filters = { view: 'list', status: 'open', page: '', author: '' };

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
  return {
    view: view === 'board' || view === 'list' ? view : lastView(),
    status: STATUSES.includes(status) ? status : DEFAULTS.status,
    page: params.get('page') ?? '',
    author: params.get('author') ?? '',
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

/** The staging page at the comment's pin. */
function pinUrl(r: ProjectCommentRow): string {
  const url = new URL(r.pageUrl);
  url.hash = `${BRAND.slug}-${r.number}`;
  return url.toString();
}

type CommentsProps = {
  project: ProjectDTO;
  onShare: () => void;
  /** Told how many comments are open, for the count in the sidebar. */
  onOpenCount: (count: number) => void;
};

export function Comments({ project, onShare, onOpenCount }: CommentsProps) {
  const [rows, setRows] = useState<ProjectCommentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(readFilters);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<ProjectCommentRow[] | null>(null);
  // Where the open comment was in the list, for stepping on after it was resolved out of it.
  const lastIndex = useRef(0);

  const loadRows = () =>
    api<ProjectCommentsResponse>('GET', `/projects/${project.id}/comments`)
      .then((d) => {
        setRows(d.comments);
        markSeen(project.id);
      })
      .catch((err) => setError(errorText(err, 'Could not load comments')));

  useEffect(() => {
    void loadRows();
  }, [project.id]);

  // What clients and teammates do on the site shows up here without a reload.
  useLive(async () => {
    const { comments } = await api<ProjectCommentsResponse>('GET', `/projects/${project.id}/comments`);
    return () => {
      if (rows === null) setError(null);
      setRows(comments);
      markSeen(project.id);
    };
  });

  useEffect(() => {
    if (rows) onOpenCount(rows.filter((r) => r.status === 'open').length);
  }, [rows]);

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
            ? 'in review'
            : 'reopened'
          : change.inReview
            ? 'in review'
            : 'back to open';
    // Resolving again would not bring back who resolved it and when, so a reopen has no undo.
    const undo: UpdateProjectCommentInput | null =
      change.status === 'open'
        ? null
        : change.status === 'resolved'
          ? // The selection is from one tab, so all of it was in review or none of it.
            { status: 'open', ...(first.inReview ? { inReview: true } : {}) }
          : { inReview: !change.inReview };
    toast.success(
      `${what} ${done}`,
      undo ? { action: { label: 'Undo', onClick: () => void update(targets.map((r) => r.id), undo) } } : undefined,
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

  if (rows === null) return error ? <ErrorText>{error}</ErrorText> : <TableSkeleton />;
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

  const matches = rows.filter(
    (r) => (!filters.page || r.pagePath === filters.page) && (!filters.author || r.authorName === filters.author),
  );
  const visible = matches.filter((r) => statusOf(r) === filters.status);
  const chosen = visible.filter((r) => selected.has(r.id));
  const board = filters.view === 'board';
  const narrowed = filters.page !== '' || filters.author !== '';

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
            onValueChange={([value]) => value && filter({ status: value as Status })}
          >
            {STATUSES.map((status) => (
              <ToggleGroupItem key={status} value={status}>
                {STATUS_LABELS[status]}
                <span className="font-normal text-muted-foreground tabular-nums">{matches.filter((r) => statusOf(r) === status).length}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <FilterSelect label="Page" all="All pages" values={rows.map((r) => r.pagePath)} value={filters.page} labelOf={pageLabel} onChange={(page) => filter({ page })} />
        <FilterSelect label="Author" all="All authors" values={rows.map((r) => r.authorName)} value={filters.author} onChange={(author) => filter({ author })} />
        <ToggleGroup
          aria-label="View"
          variant="outline"
          spacing={0}
          className="ml-auto"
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

      {board && matches.length > 0 ? (
        <CommentBoard
          projectId={project.id}
          rows={matches}
          openId={openId}
          busy={busy}
          onOpen={setOpenId}
          onMove={(row, to) => act([row], changeTo(row, to))}
          onDelete={(row) => setToDelete([row])}
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={narrowed ? <SearchXIcon /> : filters.status === 'open' ? <CircleCheckIcon /> : filters.status === 'review' ? <EyeIcon /> : <MessageSquareIcon />}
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
                          <span className="truncate font-mono">{pageLabel(r.pagePath)}</span>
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
                  <TableCell className="text-muted-foreground" title={formatDateTime(r.createdAt)}>
                    {formatRelative(r.createdAt)}
                  </TableCell>
                  <TableCell className="pr-4" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {r.status === 'open' && (
                        <RowAction
                          label={r.inReview ? `Move comment ${r.number} back to open` : `Mark comment ${r.number} as in review`}
                          hint={r.inReview ? 'Back to open' : 'Mark as in review'}
                          disabled={busy}
                          onClick={() => act([r], { inReview: !r.inReview })}
                        >
                          {r.inReview ? <EyeOffIcon /> : <EyeIcon />}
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
          <Button size="sm" disabled={busy} onClick={() => act(chosen, { status: filters.status === 'resolved' ? 'open' : 'resolved' })}>
            {filters.status === 'resolved' ? <RotateCcwIcon data-icon="inline-start" /> : <CircleCheckIcon data-icon="inline-start" />}
            {filters.status === 'resolved' ? 'Reopen' : 'Resolve'} {chosen.length}
          </Button>
          {filters.status !== 'resolved' && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act(chosen, { inReview: filters.status === 'open' })}>
              {filters.status === 'open' ? <EyeIcon data-icon="inline-start" /> : <EyeOffIcon data-icon="inline-start" />}
              {filters.status === 'open' ? 'In review' : 'Back to open'}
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
        url={openRow ? pinUrl(openRow) : ''}
        previous={previous}
        next={next}
        busy={busy}
        onOpen={setOpenId}
        onUpdate={(change) => openRow && act([openRow], change)}
        onDelete={() => openRow && setToDelete([openRow])}
        onClose={() => setOpenId(null)}
      />
      <DeleteComments rows={toDelete} onDelete={remove} onClose={() => setToDelete(null)} />
    </div>
  );
}

type FilterSelectProps = { label: string; all: string; values: string[]; value: string; labelOf?: (value: string) => string; onChange: (value: string) => void };

/** One value or all of them. Left out while there is nothing to choose between. */
function FilterSelect({ label, all, values, value, labelOf = (v) => v, onChange }: FilterSelectProps) {
  const options = [...new Set(value ? [...values, value] : values)].sort((a, b) => a.localeCompare(b));
  if (options.length < 2 && !value) return null;
  // Names come from people, so the "all" item is told apart by its position, not its text.
  const items = [{ value: '', label: all }, ...options.map((o) => ({ value: o, label: labelOf(o) }))];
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
