import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleCheckIcon,
  CircleIcon,
  ContrastIcon,
  ExternalLinkIcon,
  RotateCcwIcon,
  Trash2Icon,
} from 'lucide-react';
import { imagesOf, SCREENSHOT } from '@stagepin/shared/attachments';
import { pageLabel } from '@stagepin/shared/page';
import { splitMentions } from '@stagepin/shared/mentions';
import type { CommentDTO, MentionDTO, ProjectCommentRow, ProjectThreadResponse, UpdateProjectCommentInput } from '@stagepin/shared/schemas';
import { api } from '../api';
import { InWorkLine, ResolvedLine, ScreenMark, StatusBadge, environmentLines } from './comment-parts';
import { ErrorText } from '@/components/page';
import { RowAction } from '@/components/row-action';
import { Button, buttonVariants } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';
import { useLive } from '@/lib/live';
import { formatDateTime, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PersonAvatar } from '@/components/person-avatar';
import { Attachments } from '@/components/attachments';
import { Recording } from '@/components/recording';
import { FileList } from '@/components/file-list';

type SheetProps = {
  projectId: string;
  row: ProjectCommentRow | null;
  /** The page at the comment's pin, or null when its address is not a web page. */
  url: string | null;
  /** Ids of the neighbours in the list, or null at its ends. */
  previous: string | null;
  next: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onUpdate: (change: UpdateProjectCommentInput) => void;
  /** The thread is on screen, with its messages up to this time. */
  onRead: (id: string, until: string) => void;
  onDelete: () => void;
  onClose: () => void;
};

/**
 * Reading a comment without leaving the dashboard: the whole text, the images, the
 * replies and the actions. Up and down arrows step through the list.
 */
export function CommentSheet({ projectId, row, url, previous, next, busy, onOpen, onUpdate, onRead, onDelete, onClose }: SheetProps) {
  const [thread, setThread] = useState<CommentDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rowId = row?.id;

  useEffect(() => {
    if (!rowId) return;
    let alive = true;
    setThread(null);
    setError(null);
    api<ProjectThreadResponse>('GET', `/projects/${projectId}/comments/${rowId}`)
      .then(({ comment }) => alive && setThread(comment))
      .catch((err) => alive && setError(errorText(err, 'Could not load the comment')));
    return () => {
      alive = false;
    };
  }, [projectId, rowId]);

  // New replies show up while the sheet is open.
  const shownId = useRef(rowId);
  shownId.current = rowId;
  useLive(async () => {
    const { comment } = await api<ProjectThreadResponse>('GET', `/projects/${projectId}/comments/${rowId}`);
    return () => {
      if (comment.id !== shownId.current) return; // stepped on to another comment meanwhile
      setError(null);
      setThread(comment);
    };
  }, rowId !== undefined);

  useEffect(() => {
    if (thread?.unread) onRead(thread.id, thread.replies.reduce((last, r) => (r.createdAt > last ? r.createdAt : last), thread.createdAt));
  }, [thread]);

  const onKeyDown = (e: KeyboardEvent) => {
    const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable="true"]');
    if (typing || e.altKey || e.metaKey || e.ctrlKey) return;
    const to = e.key === 'ArrowDown' || e.key === 'j' ? next : e.key === 'ArrowUp' || e.key === 'k' ? previous : null;
    if (!to) return;
    e.preventDefault();
    onOpen(to);
  };

  return (
    <Sheet open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 data-[side=right]:sm:max-w-lg" onKeyDown={onKeyDown}>
        {row && (
          <>
            <SheetHeader className="border-b pr-12">
              <div className="flex items-center gap-2">
                <SheetTitle className="text-base">Comment #{row.number}</SheetTitle>
                <StatusBadge row={row} />
                <ScreenMark row={row} />
                <span className="ml-auto flex items-center">
                  <Button variant="ghost" size="icon-sm" aria-label="Previous comment" title="Previous (↑)" disabled={!previous} onClick={() => previous && onOpen(previous)}>
                    <ChevronUpIcon />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Next comment" title="Next (↓)" disabled={!next} onClick={() => next && onOpen(next)}>
                    <ChevronDownIcon />
                  </Button>
                </span>
              </div>
              <SheetDescription className="truncate font-mono text-xs">{pageLabel(row.pagePath)}</SheetDescription>
            </SheetHeader>

            <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-4">
              <Message
                name={row.authorName}
                email={row.authorEmail}
                avatar={thread?.authorAvatar ?? row.authorAvatar}
                at={row.createdAt}
                // What was said stands under the video, with its times.
                body={thread?.video && !thread.video.hasNote ? '' : (thread?.body ?? row.body ?? '')}
                mentions={thread?.mentions}
              />

              {error && <ErrorText>{error}</ErrorText>}
              {thread?.video && <Recording key={`${thread.id} video`} video={thread.video} />}
              {thread && (
                <Attachments key={thread.id} base={`/projects/${projectId}/comments/${thread.id}`} number={row.number} list={imagesOf(thread)} />
              )}
              {thread && <FileList key={`${thread.id} files`} base={`/projects/${projectId}/comments/${thread.id}`} list={thread.files} />}

              <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Page</dt>
                <dd className="truncate font-mono text-xs leading-5">{row.pageUrl}</dd>
                {row.inReview && (
                  <>
                    <dt className="text-muted-foreground">In work</dt>
                    <dd>
                      <InWorkLine row={row} withAvatar />
                    </dd>
                  </>
                )}
                {row.status === 'resolved' && row.resolvedBy && (
                  <>
                    <dt className="text-muted-foreground">Resolved</dt>
                    <dd>
                      <ResolvedLine row={row} withAvatar />
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">Environment</dt>
                <dd>
                  {environmentLines(row).map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </dd>
                {thread?.hasScreenshot && (
                  <>
                    <dt className="text-muted-foreground">Screenshot</dt>
                    <dd className="max-w-60">
                      <Attachments
                        key={thread.id}
                        base={`/projects/${projectId}/comments/${thread.id}`}
                        number={row.number}
                        list={[SCREENSHOT]}
                      />
                    </dd>
                  </>
                )}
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
                      <Message key={r.id} name={r.authorName} avatar={r.authorAvatar} at={r.createdAt} body={r.body} mentions={r.mentions}>
                        <Attachments
                          base={`/projects/${projectId}/comments/${r.id}`}
                          number={row.number}
                          list={imagesOf(r)}
                        />
                        <FileList base={`/projects/${projectId}/comments/${r.id}`} list={r.files} />
                      </Message>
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
              {row.status === 'open' && (
                <Button variant="outline" disabled={busy} onClick={() => onUpdate({ inReview: !row.inReview })}>
                  {row.inReview ? <CircleIcon data-icon="inline-start" /> : <ContrastIcon data-icon="inline-start" />}
                  {row.inReview ? 'Back to open' : 'Mark as in work'}
                </Button>
              )}
              <RowAction label="Delete" hint="Delete" disabled={busy} onClick={onDelete}>
                <Trash2Icon />
              </RowAction>
              {url && (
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

function Message({
  name,
  email,
  avatar,
  at,
  body,
  mentions = [],
  children,
}: {
  name: string;
  /** A client's email, shown to the team next to the name. */
  email?: string | null | undefined;
  avatar?: string | null | undefined;
  at: string;
  body: string;
  /** People pinged in the text. Missing from an older API. */
  mentions?: MentionDTO[] | undefined;
  children?: ReactNode;
}) {
  return (
    <article className="flex gap-3">
      <PersonAvatar name={name} src={avatar} className="size-8" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex items-baseline gap-2 text-sm">
          <span className="font-medium">{name}</span>
          {email && (
            <a className="truncate text-xs text-muted-foreground hover:underline" href={`mailto:${email}`}>
              {email}
            </a>
          )}
          <time className="text-xs text-muted-foreground" dateTime={at} title={formatDateTime(at)}>
            {formatRelative(at)}
          </time>
        </p>
        {body && (
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
            {splitMentions(body, mentions.map((m) => m.name)).map((part, i) =>
              part.name ? (
                <span key={i} className="font-medium text-primary">
                  {part.text}
                </span>
              ) : (
                part.text
              ),
            )}
          </p>
        )}
        {children}
      </div>
    </article>
  );
}
