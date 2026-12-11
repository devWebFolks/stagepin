import { useEffect, useRef, useState } from 'react';
import { ImageIcon, LaptopIcon, SmartphoneIcon } from 'lucide-react';
import type { ProjectCommentRow } from '@stagepin/shared/schemas';
import { apiBlob } from '../api';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/** Open is the normal state, so it stays quiet. */
export function StatusBadges({ row }: { row: ProjectCommentRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      {row.status === 'open' ? <Badge variant="outline">Open</Badge> : <Badge variant="secondary">Resolved</Badge>}
      {row.archivedAt && <Badge variant="secondary">Archived</Badge>}
    </span>
  );
}

/** Everything known about the browser the comment was left from, one fact per line. */
export function environmentLines(r: ProjectCommentRow): string[] {
  const lines = [r.browser, [r.device, r.os].filter(Boolean).join(', '), r.viewport && `${r.viewport.w} × ${r.viewport.h}`];
  const known = lines.filter((line): line is string => Boolean(line));
  return known.length > 0 ? known : ['Unknown'];
}

/** The environment on one quiet line: device kind, browser and screen size. The rest is in the tooltip. */
export function EnvironmentLine({ row: r }: { row: ProjectCommentRow }) {
  if (!r.browser && !r.viewport && !r.device) return null;
  const Icon = /mobile|tablet/i.test(r.device ?? '') ? SmartphoneIcon : LaptopIcon;
  // "Chrome 131.0.6778.86" reads as "Chrome 131".
  const browser = r.browser?.replace(/(\d+)(\.\d+)+/, '$1');
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex flex-none items-center gap-1" />}>
        <Icon className="size-3.5" aria-hidden="true" />
        {[browser, r.viewport && `${r.viewport.w} × ${r.viewport.h}`].filter(Boolean).join(' · ')}
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start gap-0.5">
        {environmentLines(r).map((line) => (
          <span key={line}>{line}</span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

/** A small preview of the comment's screenshot, loaded when the row scrolls into view. */
export function Thumbnail({ projectId, row }: { projectId: string; row: ProjectCommentRow }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !row.hasScreenshot) return;
    let alive = true;
    let objectUrl: string | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        apiBlob(`/projects/${projectId}/comments/${row.id}/screenshot`)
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
  }, [projectId, row.id, row.hasScreenshot]);

  if (!row.hasScreenshot) return null;
  return (
    <span ref={ref} className="flex h-10 w-15 flex-none items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
      {url ? <img src={url} alt="" className="size-full object-cover object-top" /> : <ImageIcon className="size-4" aria-hidden="true" />}
    </span>
  );
}
