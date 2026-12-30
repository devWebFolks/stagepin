import { useEffect, useRef, useState } from 'react';
import { CircleCheckIcon, ContrastIcon, ImageIcon, LaptopIcon, PaperclipIcon, SmartphoneIcon, TabletIcon, VideoIcon } from 'lucide-react';
import { imagesOf, SCREENSHOT } from '@stagepin/shared/attachments';
import { pageLabel } from '@stagepin/shared/page';
import { clock } from '@stagepin/shared/recordings';
import type { ProjectCommentRow } from '@stagepin/shared/schemas';
import { apiBlob } from '../api';
import { PersonAvatar } from '@/components/person-avatar';
import { Badge } from '@/components/ui/badge';
import { STATUS_LABELS, STATUS_LOOKS, statusOf, type Status } from '@/lib/comment-status';
import { cn } from '@/lib/utils';
import { formatDateTime, formatRelative } from '@/lib/format';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const { Icon, icon } = STATUS_LOOKS[status];
  return <Icon className={cn('size-4', icon, className)} aria-hidden="true" />;
}

export function StatusBadge({ row }: { row: ProjectCommentRow }) {
  const status = statusOf(row);
  const { Icon, badge } = STATUS_LOOKS[status];
  return (
    <Badge className={badge}>
      <Icon data-icon="inline-start" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </Badge>
  );
}

/** The status, and under it who set it and when. */
export function StatusCell({ row }: { row: ProjectCommentRow }) {
  const by = row.inReview ?? row.resolvedBy;
  const at = row.inReview?.at ?? row.resolvedAt;
  return (
    <span className="flex flex-col items-start gap-1">
      <StatusBadge row={row} />
      {by && (
        <span className="max-w-40 truncate text-xs text-muted-foreground" title={at ? `${by.name}, ${formatDateTime(at)}` : by.name}>
          <span className="sr-only">by </span>
          {by.name}
          {at && ` · ${formatRelative(at)}`}
        </span>
      )}
    </span>
  );
}

/** Someone else wrote in the thread since this person last opened it. */
export function UnreadDot({ className }: { className?: string }) {
  return (
    <span className={cn('size-2 flex-none rounded-full bg-unread', className)} title="Unread">
      <span className="sr-only">Unread</span>
    </span>
  );
}

/** "Resolved by Dana · 2 hours ago" on a resolved thread; nothing while open or when unknown. */
export function ResolvedLine({ row: r, withAvatar = false }: { row: ProjectCommentRow; withAvatar?: boolean }) {
  if (r.status !== 'resolved' || !r.resolvedBy) return null;
  return (
    <span className="inline-flex flex-none items-center gap-1" title={r.resolvedAt ? formatDateTime(r.resolvedAt) : undefined}>
      {withAvatar ? (
        <PersonAvatar name={r.resolvedBy.name} src={r.resolvedBy.avatar} className="size-5" />
      ) : (
        <CircleCheckIcon className="size-3.5" aria-hidden="true" />
      )}
      Resolved by {r.resolvedBy.name}
      {r.resolvedAt && <> · {formatRelative(r.resolvedAt)}</>}
    </span>
  );
}

/** "In work by Alex · 2 hours ago" on an open thread that someone is on. */
export function InWorkLine({ row: r, withAvatar = false }: { row: ProjectCommentRow; withAvatar?: boolean }) {
  if (!r.inReview) return null;
  return (
    <span className="inline-flex flex-none items-center gap-1" title={formatDateTime(r.inReview.at)}>
      {withAvatar ? (
        <PersonAvatar name={r.inReview.name} src={r.inReview.avatar} className="size-5" />
      ) : (
        <ContrastIcon className="size-3.5" aria-hidden="true" />
      )}
      In work by {r.inReview.name} · {formatRelative(r.inReview.at)}
    </span>
  );
}

/** "Video 0:42  2 files  1 reply": what else there is to open in the thread. */
export function Extras({ row: { videoSeconds, fileCount = 0, replies, newReplies = 0 } }: { row: ProjectCommentRow }) {
  return (
    <>
      {videoSeconds ? (
        <span className="inline-flex flex-none items-center gap-1">
          <VideoIcon className="size-3.5" aria-hidden="true" />
          Video {clock(videoSeconds)}
        </span>
      ) : null}
      {fileCount > 0 && (
        <span className="inline-flex flex-none items-center gap-1">
          <PaperclipIcon className="size-3.5" aria-hidden="true" />
          {fileCount} {fileCount === 1 ? 'file' : 'files'}
        </span>
      )}
      {replies > 0 && (
        <span>
          {replies} {replies === 1 ? 'reply' : 'replies'}
          {newReplies > 0 && <span className="font-medium text-unread"> · {newReplies} new</span>}
        </span>
      )}
    </>
  );
}

/** Everything known about the browser the comment was left from, one fact per line. */
export function environmentLines(r: ProjectCommentRow): string[] {
  const lines = [r.browser, [r.device, r.os].filter(Boolean).join(', '), r.viewport && `${r.viewport.w} × ${r.viewport.h}`];
  const known = lines.filter((line): line is string => Boolean(line));
  return known.length > 0 ? known : ['Unknown'];
}

const SMALL = { mobile: { Icon: SmartphoneIcon, label: 'Mobile' }, tablet: { Icon: TabletIcon, label: 'Tablet' } };
const smallScreen = (r: ProjectCommentRow) => (r.screen === 'mobile' || r.screen === 'tablet' ? SMALL[r.screen] : null);

/** "Mobile" or "Tablet", when the comment is about the page on a small screen. */
export function ScreenMark({ row: r }: { row: ProjectCommentRow }) {
  const small = smallScreen(r);
  if (!small) return null;
  return (
    <span className="inline-flex flex-none items-center gap-1 text-xs text-muted-foreground" title={r.viewport ? `${r.viewport.w} × ${r.viewport.h}` : undefined}>
      <small.Icon className="size-3.5" aria-hidden="true" />
      {small.label}
    </span>
  );
}

/** The environment on one quiet line: device kind, browser and screen size. The rest is in the tooltip. */
export function EnvironmentLine({ row: r }: { row: ProjectCommentRow }) {
  if (!r.browser && !r.viewport && !r.device) return null;
  const small = smallScreen(r);
  const Icon = small?.Icon ?? LaptopIcon;
  // "Chrome 131.0.6778.86" reads as "Chrome 131".
  const browser = r.browser?.replace(/(\d+)(\.\d+)+/, '$1');
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex flex-none items-center gap-1" />}>
        <Icon className="size-3.5" aria-hidden="true" />
        {[small?.label, browser, r.viewport && `${r.viewport.w} × ${r.viewport.h}`].filter(Boolean).join(' · ')}
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start gap-0.5">
        {environmentLines(r).map((line) => (
          <span key={line}>{line}</span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

/** A small preview of the first added image, or of the page when there is none, loaded when the row scrolls into view. */
export function Thumbnail({ projectId, row }: { projectId: string; row: ProjectCommentRow }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const images = imagesOf(row);
  const list = images.length === 0 && row.hasScreenshot ? [SCREENSHOT] : images;
  const path = list[0]?.path;

  useEffect(() => {
    const el = ref.current;
    if (!el || !path) return;
    let alive = true;
    let objectUrl: string | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        apiBlob(`/projects/${projectId}/comments/${row.id}/${path}`)
          .then((blob) => {
            if (!alive) return;
            objectUrl = URL.createObjectURL(blob);
            setUrl(objectUrl);
          })
          .catch(() => undefined); // the placeholder stays
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => {
      alive = false;
      observer.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, row.id, path]);

  if (!path) return null;
  return (
    <span ref={ref} className="relative flex h-10 w-15 flex-none items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
      {url ? <img src={url} alt="" draggable={false} className="size-full object-cover object-top" /> : <ImageIcon className="size-4" aria-hidden="true" />}
      {list.length > 1 && (
        <span className="absolute right-0.5 bottom-0.5 rounded-sm bg-foreground/80 px-1 text-xs leading-4 text-background">+{list.length - 1}</span>
      )}
    </span>
  );
}

/** The comment's page, which narrows the list to that page when clicked. */
export function PageFilterLink({ path, onPick }: { path: string; onPick?: ((path: string) => void) | undefined }) {
  const label = pageLabel(path);
  if (!onPick) return <span className="truncate font-mono">{label}</span>;
  return (
    <button
      type="button"
      title="Show only comments on this page"
      className="truncate rounded-sm font-mono underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      onClick={(e) => {
        e.stopPropagation();
        onPick(path);
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {label}
    </button>
  );
}
