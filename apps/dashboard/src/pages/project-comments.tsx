import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
  ImageIcon,
  LayersIcon,
  MessageSquareIcon,
  PlusIcon,
  RotateCcwIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type {
  CommentDTO,
  ProjectCommentRow,
  ProjectCommentsResponse,
  ProjectDTO,
  ProjectThreadResponse,
  UpdateProjectCommentInput,
  VersionDTO,
  VersionsResponse,
} from '@stagepin/shared/schemas';
import { api, apiBlob, RequestError } from '../api';
import { EmptyState, ErrorText, TableSkeleton } from '@/components/page';
import { RowAction } from '@/components/row-action';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatDay, formatRelative, formatTime, initials } from '@/lib/format';

function errorText(err: unknown, fallback: string): string {
  return err instanceof RequestError ? err.message.replace(/^[\w.]+: /, '') : fallback;
}

/** Version filter: the current version, one earlier version by number, or all of them. */
type Filter = 'current' | 'all' | `${number}`;

/**
 * The staging page at the comment's pin. A comment of an earlier version opens that
 * version in the widget, read only.
 */
function pinUrl(r: ProjectCommentRow, current: number | undefined): string {
  const url = new URL(r.pageUrl);
  if (r.versionNumber !== undefined && current !== undefined && r.versionNumber !== current) {
    url.searchParams.set(`${BRAND.slug}-version`, String(r.versionNumber));
  }
  url.hash = `${BRAND.slug}-${r.number}`;
  return url.toString();
}

export function Comments({ project }: { project: ProjectDTO }) {
  const [rows, setRows] = useState<ProjectCommentRow[] | null>(null);
  const [versions, setVersions] = useState<VersionDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('current');
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newVersion, setNewVersion] = useState(false);

  const loadRows = () =>
    api<ProjectCommentsResponse>('GET', `/projects/${project.id}/comments`)
      .then((d) => setRows(d.comments))
      .catch((err) => setError(errorText(err, 'Could not load comments')));

  useEffect(() => {
    void loadRows();
    api<VersionsResponse>('GET', `/projects/${project.id}/versions`)
      .then((d) => setVersions(d.versions))
      .catch(() => setVersions([]));
  }, [project.id]);

  const update = async (r: ProjectCommentRow, change: UpdateProjectCommentInput) => {
    setBusy(r.id);
    setError(null);
    try {
      const d = await api<ProjectCommentsResponse>('PATCH', `/projects/${project.id}/comments/${r.id}`, change);
      setRows(d.comments);
      // Reopening a thread of an earlier version brings it into the current one.
      if (change.status === 'open' && versions?.length) {
        void api<VersionsResponse>('GET', `/projects/${project.id}/versions`).then((v) => setVersions(v.versions));
      }
    } catch (err) {
      setError(errorText(err, 'Could not update the comment'));
    } finally {
      setBusy(null);
    }
  };

  if (rows === null || versions === null) return error ? <ErrorText>{error}</ErrorText> : <TableSkeleton />;
  if (rows.length === 0) {
    return (
      <EmptyState icon={<MessageSquareIcon />} title="No comments yet">
        Comments left on the staging site show up here, across all pages.
      </EmptyState>
    );
  }

  const current = versions[0];
  const inFilter = (r: ProjectCommentRow) =>
    filter === 'all' ||
    // Rows from an API without versions count as the current version.
    (r.versionNumber ?? current?.number) === (filter === 'current' ? current?.number : Number(filter));
  const inVersion = rows.filter(inFilter);
  const archivedCount = inVersion.filter((r) => r.archivedAt).length;
  const visible = inVersion.filter((r) => showArchived || !r.archivedAt);
  const openRow = rows.find((r) => r.id === openId) ?? null;
  const openIndex = openRow ? visible.findIndex((r) => r.id === openRow.id) : -1;
  const filterItems = [
    ...(current ? [{ value: 'current', label: `${current.name} (current)` }] : []),
    ...versions.slice(1).map((v) => ({ value: String(v.number), label: v.name })),
    { value: 'all', label: 'All versions' },
  ];

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Select items={filterItems} value={filter} onValueChange={(value) => value && setFilter(value as Filter)}>
          <SelectTrigger aria-label="Version" className="min-w-48">
            <LayersIcon className="text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {filterItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {archivedCount > 0 && (
          <Label className="w-fit font-normal text-muted-foreground">
            <Checkbox checked={showArchived} onCheckedChange={(checked) => setShowArchived(checked === true)} />
            Show archived ({archivedCount})
          </Label>
        )}
        {current && (
          <span className="ml-auto text-sm text-muted-foreground">Clients see only the current version.</span>
        )}
        {current && (
          <Button variant="outline" onClick={() => setNewVersion(true)}>
            <PlusIcon data-icon="inline-start" />
            New version
          </Button>
        )}
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={<ArchiveIcon />} title={inVersion.length ? 'All comments here are archived.' : 'No comments in this version yet.'} />
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12 pl-4">#</TableHead>
                <TableHead className="min-w-64">Comment</TableHead>
                <TableHead>Author</TableHead>
                <TableHead>Status</TableHead>
                {filter === 'all' && <TableHead>Version</TableHead>}
                <TableHead>Environment</TableHead>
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
                  data-state={r.id === openId ? 'selected' : undefined}
                  className={`cursor-pointer align-top outline-none focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset ${r.archivedAt ? 'text-muted-foreground' : ''}`}
                  onClick={() => setOpenId(r.id)}
                  onKeyDown={(e: KeyboardEvent) => {
                    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                    e.preventDefault();
                    setOpenId(r.id);
                  }}
                >
                  <TableCell className="pl-4 font-medium tabular-nums">{r.number}</TableCell>
                  <TableCell className="max-w-96 whitespace-normal">
                    {r.body && <p className="line-clamp-2 break-words">{r.body}</p>}
                    <p className="mt-0.5 flex items-center gap-1 font-mono text-xs text-muted-foreground">
                      <span className="truncate">{r.pagePath}</span>
                      {r.replies > 0 && (
                        <span className="flex-none font-sans">
                          · {r.replies} {r.replies === 1 ? 'reply' : 'replies'}
                        </span>
                      )}
                    </p>
                  </TableCell>
                  <TableCell>{r.authorName}</TableCell>
                  <TableCell>
                    <StatusBadges row={r} />
                  </TableCell>
                  {filter === 'all' && <TableCell className="text-muted-foreground">{r.versionName ?? '—'}</TableCell>}
                  <TableCell className="text-xs text-muted-foreground">
                    <Environment row={r} />
                  </TableCell>
                  <TableCell className="text-muted-foreground" title={formatDateTime(r.createdAt)}>
                    <p className="text-foreground">{formatRelative(r.createdAt)}</p>
                    <p className="text-xs tabular-nums">
                      {formatDay(r.createdAt)}, {formatTime(r.createdAt)}
                    </p>
                  </TableCell>
                  <TableCell className="pr-4" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    <div className="flex justify-end gap-1">
                      <RowAction
                        label={`${r.status === 'open' ? 'Resolve' : 'Reopen'} comment ${r.number}`}
                        hint={r.status === 'open' ? 'Resolve' : 'Reopen'}
                        disabled={busy === r.id}
                        onClick={() => update(r, { status: r.status === 'open' ? 'resolved' : 'open' })}
                      >
                        {r.status === 'open' ? <CircleCheckIcon /> : <RotateCcwIcon />}
                      </RowAction>
                      <RowAction
                        label={`${r.archivedAt ? 'Restore' : 'Archive'} comment ${r.number}`}
                        hint={r.archivedAt ? 'Restore' : 'Archive'}
                        disabled={busy === r.id}
                        onClick={() => update(r, { archived: !r.archivedAt })}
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

      <CommentSheet
        projectId={project.id}
        row={openRow}
        url={openRow ? pinUrl(openRow, current?.number) : ''}
        position={openIndex >= 0 ? { index: openIndex, total: visible.length } : null}
        busy={openRow !== null && busy === openRow.id}
        onStep={(step) => {
          const next = visible[openIndex + step];
          if (next) setOpenId(next.id);
        }}
        onUpdate={(change) => openRow && update(openRow, change)}
        onClose={() => setOpenId(null)}
      />

      {current && (
        <NewVersionDialog
          open={newVersion}
          projectId={project.id}
          current={current}
          onOpenChange={setNewVersion}
          onCreated={(next) => {
            setVersions(next);
            setFilter('current');
            setNewVersion(false);
            void loadRows();
            toast.success(`${next[0]?.name ?? 'New version'} started`);
          }}
        />
      )}
    </div>
  );
}

function StatusBadges({ row }: { row: ProjectCommentRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      {row.status === 'open' ? <Badge>Open</Badge> : <Badge variant="secondary">Resolved</Badge>}
      {row.archivedAt && <Badge variant="outline">Archived</Badge>}
    </span>
  );
}

function Environment({ row: r }: { row: ProjectCommentRow }) {
  if (!r.browser && !r.device && !r.os && !r.viewport) return <>—</>;
  return (
    <>
      <p className="text-foreground">{r.browser ?? 'Unknown browser'}</p>
      <p>{[r.device, r.os].filter(Boolean).join(', ')}</p>
      {r.viewport && (
        <p className="tabular-nums">
          {r.viewport.w} × {r.viewport.h}
        </p>
      )}
    </>
  );
}

type SheetProps = {
  projectId: string;
  row: ProjectCommentRow | null;
  url: string;
  position: { index: number; total: number } | null;
  busy: boolean;
  onStep: (step: -1 | 1) => void;
  onUpdate: (change: UpdateProjectCommentInput) => void;
  onClose: () => void;
};

/**
 * Reading a comment without leaving the dashboard: the whole text, the screenshot, the
 * replies and the actions. Up and down arrows step through the list.
 */
function CommentSheet({ projectId, row, url, position, busy, onStep, onUpdate, onClose }: SheetProps) {
  const [thread, setThread] = useState<CommentDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const rowId = row?.id;

  useEffect(() => {
    if (!rowId) return;
    let alive = true;
    setThread(null);
    setError(null);
    setShot(null);
    let objectUrl: string | null = null;
    api<ProjectThreadResponse>('GET', `/projects/${projectId}/comments/${rowId}`)
      .then(async ({ comment }) => {
        if (!alive) return;
        setThread(comment);
        if (!comment.hasScreenshot) return;
        const blob = await apiBlob(`/projects/${projectId}/comments/${rowId}/screenshot`);
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setShot(objectUrl);
      })
      .catch((err) => alive && setError(errorText(err, 'Could not load the comment')));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, rowId]);

  const canStep = (step: -1 | 1) => position !== null && position.index + step >= 0 && position.index + step < position.total;
  const onKeyDown = (e: KeyboardEvent) => {
    const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable="true"]');
    if (typing || e.altKey || e.metaKey || e.ctrlKey) return;
    const step = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0;
    if (step === 0 || !canStep(step)) return;
    e.preventDefault();
    onStep(step);
  };

  return (
    <Sheet open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 data-[side=right]:sm:max-w-lg" onKeyDown={onKeyDown}>
        {row && (
          <>
            <SheetHeader className="border-b pr-12">
              <div className="flex items-center gap-2">
                <SheetTitle className="text-base">Comment #{row.number}</SheetTitle>
                <StatusBadges row={row} />
                <span className="ml-auto flex items-center">
                  <Button variant="ghost" size="icon-sm" aria-label="Previous comment" title="Previous (↑)" disabled={!canStep(-1)} onClick={() => onStep(-1)}>
                    <ChevronUpIcon />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Next comment" title="Next (↓)" disabled={!canStep(1)} onClick={() => onStep(1)}>
                    <ChevronDownIcon />
                  </Button>
                </span>
              </div>
              <SheetDescription className="truncate font-mono text-xs">{row.pagePath}</SheetDescription>
            </SheetHeader>

            <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-4">
              <Message name={row.authorName} at={row.createdAt} body={thread?.body ?? row.body ?? ''} />

              {error && <ErrorText>{error}</ErrorText>}
              {thread?.hasScreenshot &&
                (shot ? (
                  <a href={shot} target="_blank" rel="noopener" className="group block overflow-hidden rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <img src={shot} alt={`Screenshot attached to comment ${row.number}`} className="w-full transition-opacity group-hover:opacity-90" />
                  </a>
                ) : (
                  <Skeleton className="flex aspect-video w-full items-center justify-center text-muted-foreground">
                    <ImageIcon />
                  </Skeleton>
                ))}

              <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Page</dt>
                <dd className="truncate font-mono text-xs leading-5">{row.pageUrl}</dd>
                <dt className="text-muted-foreground">Version</dt>
                <dd>{row.versionName ?? '—'}</dd>
                <dt className="text-muted-foreground">Environment</dt>
                <dd className="text-xs text-muted-foreground">
                  <Environment row={row} />
                </dd>
              </dl>

              {thread === null && !error ? (
                <Skeleton className="h-16 w-full" />
              ) : (
                thread &&
                thread.replies.length > 0 && (
                  <section className="flex flex-col gap-4">
                    <Separator />
                    <h3 className="text-sm font-medium">
                      {thread.replies.length} {thread.replies.length === 1 ? 'reply' : 'replies'}
                    </h3>
                    {thread.replies.map((r) => (
                      <Message key={r.id} name={r.authorName} at={r.createdAt} body={r.body} />
                    ))}
                  </section>
                )
              )}
            </div>

            <SheetFooter className="flex-row flex-wrap border-t">
              <Button
                disabled={busy}
                onClick={() => onUpdate({ status: row.status === 'open' ? 'resolved' : 'open' })}
              >
                {row.status === 'open' ? <CircleCheckIcon data-icon="inline-start" /> : <RotateCcwIcon data-icon="inline-start" />}
                {row.status === 'open' ? 'Resolve' : 'Reopen'}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => onUpdate({ archived: !row.archivedAt })}>
                {row.archivedAt ? <ArchiveRestoreIcon data-icon="inline-start" /> : <ArchiveIcon data-icon="inline-start" />}
                {row.archivedAt ? 'Restore' : 'Archive'}
              </Button>
              {!row.archivedAt && (
                <a href={url} target="_blank" rel="noopener" className={cn(buttonVariants({ variant: 'ghost' }), 'ml-auto')}>
                  Open on page
                  <ExternalLinkIcon data-icon="inline-end" />
                </a>
              )}
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Message({ name, at, body }: { name: string; at: string; body: string }) {
  return (
    <article className="flex gap-3">
      <Avatar className="size-8">
        <AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex items-baseline gap-2 text-sm">
          <span className="font-medium">{name}</span>
          <time className="text-xs text-muted-foreground" dateTime={at} title={formatDateTime(at)}>
            {formatRelative(at)}
          </time>
        </p>
        <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{body}</p>
      </div>
    </article>
  );
}

type NewVersionProps = {
  open: boolean;
  projectId: string;
  current: VersionDTO;
  onOpenChange: (open: boolean) => void;
  onCreated: (versions: VersionDTO[]) => void;
};

/** A new review round: unresolved threads move into it, resolved ones stay as a record. */
function NewVersionDialog({ open, projectId, current, onOpenChange, onCreated }: NewVersionProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeholder = `Version ${current.number + 1}`;

  useEffect(() => {
    if (!open) return;
    setName('');
    setError(null);
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await api<VersionsResponse>('POST', `/projects/${projectId}/versions`, name.trim() ? { name: name.trim() } : {});
      onCreated(res.versions);
    } catch (err) {
      setError(errorText(err, 'Could not start the version'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Start a new version</DialogTitle>
            <DialogDescription>A version is one round of feedback, for example the next one after you ship the fixes.</DialogDescription>
          </DialogHeader>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
            <li>
              {current.open === 0
                ? 'There are no unresolved comments to carry over.'
                : `${current.open} unresolved ${current.open === 1 ? 'comment moves' : 'comments move'} to the new version.`}
            </li>
            <li>Resolved comments stay in {current.name}. Your team can still open it; clients only see the newest version.</li>
          </ul>
          <div className="flex flex-col gap-2">
            <Label htmlFor="version-name">
              Name <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input id="version-name" maxLength={60} placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            {error && <ErrorText>{error}</ErrorText>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Start {name.trim() || placeholder}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
