import { useEffect, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon, ImageIcon, ImageOffIcon } from 'lucide-react';
import { attachmentsOf, type Attachment } from '@stagepin/shared/attachments';
import { apiBlob } from '@/api';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Loaded = Record<string, string | 'failed'>;

/**
 * Every image of a comment: the ones its author added, then the automatic screenshot. One
 * fills the width, several share a grid; each opens full size in a popup with the rest.
 */
export function Attachments({ base, comment }: { base: string; comment: { number: number; imageCount?: number; hasScreenshot: boolean } }) {
  const [open, setOpen] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<Loaded>({});
  const list = attachmentsOf(comment);
  // The automatic screenshot joins a moment after its comment.
  const paths = list.map((item) => item.path).join();

  useEffect(() => {
    let alive = true;
    const urls: string[] = [];
    setLoaded({});
    for (const path of paths ? paths.split(',') : []) {
      apiBlob(`${base}/${path}`)
        .then((blob) => {
          if (!alive) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          setLoaded((all) => ({ ...all, [path]: url }));
        })
        .catch(() => alive && setLoaded((all) => ({ ...all, [path]: 'failed' })));
    }
    return () => {
      alive = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [base, paths]);

  if (list.length === 0) return null;
  const altOf = (item: Attachment) => `${item.label} attached to comment ${comment.number}`;
  const many = list.length > 1;
  return (
    <>
      <div className={cn('grid gap-2', many && 'grid-cols-2')}>
        {list.map((item, i) => {
          const src = loaded[item.path];
          if (!src || src === 'failed') return <Placeholder key={item.path} label={item.label} failed={src === 'failed'} />;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => setOpen(i)}
              className="group block w-full cursor-zoom-in overflow-hidden rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label={`Open ${item.label.toLowerCase()}`}
            >
              <img
                src={src}
                alt={altOf(item)}
                className={cn('w-full transition-opacity group-hover:opacity-90', many && 'aspect-video object-cover object-top')}
              />
            </button>
          );
        })}
      </div>
      <Lightbox list={list} loaded={loaded} altOf={altOf} index={open} onIndex={setOpen} />
    </>
  );
}

function Placeholder({ label, failed }: { label: string; failed: boolean }) {
  if (!failed) {
    return (
      <Skeleton className="flex aspect-video w-full items-center justify-center text-muted-foreground">
        <ImageIcon />
      </Skeleton>
    );
  }
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-lg border text-sm text-muted-foreground">
      <ImageOffIcon className="size-4" aria-hidden="true" />
      {label} unavailable
    </div>
  );
}

type LightboxProps = {
  list: Attachment[];
  loaded: Loaded;
  altOf: (item: Attachment) => string;
  index: number | null;
  onIndex: (index: number | null) => void;
};

/** Full size over the page. Closes with the close button, Escape or a click outside; arrows step through several. */
function Lightbox({ list, loaded, altOf, index, onIndex }: LightboxProps) {
  const item = index === null ? undefined : list[index];
  const src = item && loaded[item.path];
  const step = (by: number) => index !== null && onIndex((index + by + list.length) % list.length);
  return (
    <Dialog open={item !== undefined} onOpenChange={(open) => !open && onIndex(null)}>
      <DialogContent
        // Above the comment sheet (also z-50). Base UI skips the backdrop of a nested
        // dialog unless forced, so the sheet would stay bright behind the popup.
        overlayProps={{ className: 'z-[60] bg-black/60', forceRender: true }}
        className="z-[60] flex max-h-[calc(100dvh-2rem)] w-[min(1600px,calc(100vw-2rem))] flex-col gap-3 p-3 pt-12 sm:max-w-[min(1600px,calc(100vw-4rem))]"
        // Keys stay in the popup: arrows must not move the sheet behind it to another comment.
        onKeyDown={(e) => {
          e.stopPropagation();
          if (list.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(e.key === 'ArrowLeft' ? -1 : 1);
        }}
      >
        <DialogTitle className="sr-only">{item ? altOf(item) : 'Image'}</DialogTitle>
        {list.length > 1 && index !== null && (
          <div className="absolute top-2 left-3 flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Previous image" onClick={() => step(-1)}>
              <ChevronLeftIcon />
            </Button>
            <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
              {index + 1} / {list.length}
            </span>
            <Button variant="ghost" size="icon-sm" aria-label="Next image" onClick={() => step(1)}>
              <ChevronRightIcon />
            </Button>
          </div>
        )}
        {item && src && src !== 'failed' && (
          <>
            <a
              href={src}
              target="_blank"
              rel="noopener"
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'absolute top-2 right-12')}
            >
              Open in new tab
              <ExternalLinkIcon data-icon="inline-end" />
            </a>
            <img src={src} alt={altOf(item)} className="mx-auto max-h-[calc(100dvh-7rem)] w-full rounded-md object-contain" />
          </>
        )}
        {item && src === 'failed' && <p className="py-16 text-center text-sm text-muted-foreground">{item.label} unavailable</p>}
      </DialogContent>
    </Dialog>
  );
}
