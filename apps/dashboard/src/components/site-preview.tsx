import { useEffect, useRef, useState } from 'react';
import type { ProjectDTO } from '@stagepin/shared/schemas';
import { apiBlob } from '../api';
import { cn } from '@/lib/utils';

// Pictures stay for as long as the tab does, so coming back to the list shows them at once.
const pictures = new Map<string, string>();

/** Lets go of the pictures, when the person signs out. */
export function forgetPreviews(): void {
  pictures.forEach((url) => URL.revokeObjectURL(url));
  pictures.clear();
}

/**
 * How the site looks: the newest screenshot that came with a comment, loaded when the card
 * scrolls into view. Without one, the site's sharing picture (og:image); without that, the
 * screenshot the widget took when it first started there; and without that a drawn page
 * with a pin on it.
 */
export function SitePreview({ site, className }: { site: ProjectDTO; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // The newest comment screenshot first; else, when the site has no og:image, the widget's own shot.
  const useShot = !site.previewCommentId && !site.previewImageUrl && site.hasPreviewShot;
  const id = site.previewCommentId ?? (useShot ? `site:${site.id}` : null);
  const [loaded, setLoaded] = useState<{ id: string; url: string } | null>(null);
  const [broken, setBroken] = useState(false);
  const url = id ? (pictures.get(id) ?? (loaded?.id === id ? loaded.url : null)) : null;

  useEffect(() => {
    const el = ref.current;
    if (!el || !id || pictures.has(id)) return;
    let alive = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        apiBlob(useShot ? `/projects/${site.id}/preview` : `/projects/${site.id}/comments/${id}/screenshot`)
          .then((blob) => {
            if (!alive) return;
            const next = URL.createObjectURL(blob);
            pictures.set(id, next);
            setLoaded({ id, url: next });
          })
          .catch(() => undefined); // the drawn page stays
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [site.id, id, useShot]);

  return (
    <div ref={ref} className={cn('overflow-hidden bg-accent', className)} aria-hidden="true">
      {url ? (
        <img src={url} alt="" draggable={false} className="size-full object-cover object-left-top" />
      ) : site.previewImageUrl && !broken ? (
        // The site's own sharing picture, until a comment brings a screenshot.
        <img
          src={site.previewImageUrl}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      ) : (
        <DrawnPage />
      )}
    </div>
  );
}

/** A page in outline with the pin of the logo, for a site nobody has commented on yet. */
export function DrawnPage() {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMin slice" className="size-full">
      <g className="fill-card">
        <rect x="36" y="28" width="248" height="190" rx="10" />
      </g>
      <g className="fill-border">
        <rect x="52" y="42" width="36" height="7" rx="3.5" />
        <rect x="200" y="42" width="18" height="7" rx="3.5" />
        <rect x="224" y="42" width="18" height="7" rx="3.5" />
        <rect x="52" y="72" width="104" height="12" rx="4" />
        <rect x="52" y="90" width="78" height="12" rx="4" />
        <rect x="52" y="112" width="96" height="6" rx="3" />
        <rect x="52" y="160" width="66" height="50" rx="6" />
        <rect x="127" y="160" width="66" height="50" rx="6" />
        <rect x="202" y="160" width="66" height="50" rx="6" />
      </g>
      <rect x="176" y="66" width="92" height="74" rx="8" className="fill-accent" />
      <rect x="52" y="127" width="44" height="15" rx="7.5" className="fill-primary/25" />
      <image href={`${import.meta.env.BASE_URL}brand/stagepin.svg`} x="208" y="82" width="30" height="30" />
    </svg>
  );
}
