import { useState } from 'react';
import { ExternalLinkIcon } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/**
 * A screenshot thumbnail that opens full size in a popup over the page. Closes with the
 * close button, Escape or a click outside; "Open in new tab" stays available inside.
 */
export function ScreenshotLightbox({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group block w-full cursor-zoom-in overflow-hidden rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-label="Open screenshot"
      >
        <img src={src} alt={alt} className="w-full transition-opacity group-hover:opacity-90" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          // Above the comment sheet (also z-50). Base UI skips the backdrop of a nested
          // dialog unless forced, so the sheet would stay bright behind the popup.
          overlayProps={{ className: 'z-[60] bg-black/60', forceRender: true }}
          className="z-[60] flex max-h-[calc(100dvh-2rem)] w-[min(1600px,calc(100vw-2rem))] flex-col gap-3 p-3 pt-12 sm:max-w-[min(1600px,calc(100vw-4rem))]"
          // Keys stay in the popup: arrows must not move the sheet behind it to another comment.
          onKeyDown={(e) => e.stopPropagation()}
        >
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          <a
            href={src}
            target="_blank"
            rel="noopener"
            className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'absolute top-2 right-12')}
          >
            Open in new tab
            <ExternalLinkIcon data-icon="inline-end" />
          </a>
          <img src={src} alt={alt} className="mx-auto max-h-[calc(100dvh-7rem)] w-full rounded-md object-contain" />
        </DialogContent>
      </Dialog>
    </>
  );
}
