import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { ArrowRightIcon, EllipsisIcon, Trash2Icon } from 'lucide-react';
import type { ProjectCommentRow } from '@stagepin/shared/schemas';
import { cn } from 'cn';
import { Extras, InWorkLine, PageFilterLink, ResolvedLine, ScreenMark, StatusIcon, Thumbnail, UnreadDot } from './comment-parts';
import { PersonAvatar } from '@/components/person-avatar';
import { useChunks } from '@/components/show-more';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { STATUS_LABELS, statusOf, STATUSES, type Status } from '@/lib/comment-status';
import { formatDateTime, formatRelative } from '@/lib/format';

type BoardProps = {
  projectId: string;
  rows: ProjectCommentRow[];
  /** Says which list this is: another one is drawn from its start. */
  listKey: string;
  openId: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onMove: (row: ProjectCommentRow, to: Status) => Promise<void>;
  onDelete: (row: ProjectCommentRow) => void;
  /** Narrows the list to one page. */
  onPage?: (path: string) => void;
};

/**
 * The comments as a board, one column per status. A card is dragged to another column, or
 * moved from its menu, which also works by keyboard and on touch screens.
 */
export function CommentBoard({ projectId, rows, listKey, openId, busy, onOpen, onMove, onDelete, onPage }: BoardProps) {
  const [dragged, setDragged] = useState<ProjectCommentRow | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  // A moved card stands in its new column at once, while the change is being saved.
  const [moving, setMoving] = useState<{ id: string; to: Status } | null>(null);
  const columnOf = (r: ProjectCommentRow) => (moving?.id === r.id ? moving.to : statusOf(r));

  const move = async (row: ProjectCommentRow, to: Status) => {
    if (busy || statusOf(row) === to) return;
    setMoving({ id: row.id, to });
    try {
      await onMove(row, to);
    } finally {
      setMoving(null); // saved, or back where it was
    }
  };

  const endDrag = () => {
    setDragged(null);
    setOver(null);
  };

  const dropOn = (status: Status) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragged) return; // a file or a text from elsewhere
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOver(status);
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(null);
    },
    onDrop: (e: DragEvent) => {
      if (!dragged) return;
      e.preventDefault();
      void move(dragged, status);
      endDrag();
    },
  });

  const columns = STATUSES.map((status) => ({ status, cards: rows.filter((r) => columnOf(r) === status) }));
  const { limit, more } = useChunks(Math.max(...columns.map((c) => c.cards.length)), listKey);

  return (
    <>
      {/* Narrower than three columns, the board scrolls sideways. */}
      <div className="-m-1 overflow-x-auto p-1">
        <div className="grid min-w-3xl grid-cols-3 gap-4">
          {columns.map(({ status, cards }) => (
            <section
              key={status}
              aria-label={STATUS_LABELS[status]}
              className={cn(
                'flex min-h-60 min-w-0 flex-col gap-3 rounded-xl bg-muted/60 p-3 transition-colors',
                over === status && dragged && statusOf(dragged) !== status && 'bg-muted ring-2 ring-ring',
              )}
              {...dropOn(status)}
            >
              <h3 className="flex items-center gap-2 px-1 text-sm font-medium">
                <StatusIcon status={status} />
                {STATUS_LABELS[status]}
                <span className="font-normal text-muted-foreground tabular-nums">{cards.length}</span>
              </h3>
              {cards.length === 0 ? (
                <p className="px-1 text-sm text-muted-foreground">No comments</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {cards.slice(0, limit).map((r) => (
                    <li key={r.id}>
                      <BoardCard
                        projectId={projectId}
                        row={r}
                        selected={r.id === openId}
                        dragged={r.id === dragged?.id}
                        busy={busy}
                        onOpen={() => onOpen(r.id)}
                        onMove={(to) => void move(r, to)}
                        onDelete={() => onDelete(r)}
                        onPage={onPage}
                        onDragStart={() => setDragged(r)}
                        onDragEnd={endDrag}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </div>
      {more}
    </>
  );
}

type CardProps = {
  projectId: string;
  row: ProjectCommentRow;
  selected: boolean;
  dragged: boolean;
  busy: boolean;
  onOpen: () => void;
  onMove: (to: Status) => void;
  onDelete: () => void;
  onPage?: ((path: string) => void) | undefined;
  onDragStart: () => void;
  onDragEnd: () => void;
};

function BoardCard({ projectId, row: r, selected, dragged, busy, onOpen, onMove, onDelete, onPage, onDragStart, onDragEnd }: CardProps) {
  return (
    <Card
      size="sm"
      role="article"
      tabIndex={0}
      aria-label={`Open comment ${r.number}${r.unread ? ', unread' : ''}`}
      draggable={!busy}
      className={cn(
        'cursor-pointer gap-2 px-3 shadow-xs outline-none transition-shadow hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing',
        selected && 'ring-2 ring-ring',
        dragged && 'opacity-50',
      )}
      onClick={onOpen}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        onOpen();
      }}
      onDragStart={(e: DragEvent) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', `#${r.number}`); // Firefox drags nothing without data
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <div className="flex items-center gap-2">
        <span className="relative flex flex-none">
          <PersonAvatar name={r.authorName} src={r.authorAvatar} className="size-6" />
          {r.unread && <UnreadDot className="absolute -top-0.5 -right-0.5 size-2.5 ring-2 ring-card" />}
        </span>
        <span className="truncate font-medium" title={r.authorEmail ?? undefined}>
          {r.authorName}
        </span>
        <span className="flex-none text-xs text-muted-foreground" title={formatDateTime(r.createdAt)}>
          {formatRelative(r.createdAt)}
        </span>
        <ScreenMark row={r} />
        {/* The menu is no part of the card's own click, its popup included. */}
        <span className="ml-auto" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for comment ${r.number}`} disabled={busy} />}>
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto">
              {STATUSES.filter((to) => to !== statusOf(r)).map((to) => (
                <DropdownMenuItem key={to} onClick={() => onMove(to)}>
                  <ArrowRightIcon />
                  Move to {STATUS_LABELS[to]}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onDelete}>
                <Trash2Icon />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>
      <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        <span className="shrink-0">#{r.number} ·</span>
        <PageFilterLink path={r.pagePath} onPick={onPage} />
      </p>
      <div className="flex items-start gap-3">
        <p className={cn('line-clamp-3 min-w-0 flex-1 break-words', r.unread && 'font-semibold', r.status === 'resolved' && 'text-muted-foreground')}>{r.body}</p>
        <Thumbnail projectId={projectId} row={r} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground empty:hidden">
        <InWorkLine row={r} />
        <ResolvedLine row={r} />
        <Extras row={r} />
      </div>
    </Card>
  );
}
