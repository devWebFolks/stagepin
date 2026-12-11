import { useEffect, useMemo, useState } from 'preact/hooks';
import { resolveAnchor, type ResolveResult } from '@stagepin/shared/anchor';
import type { CommentDTO } from '@stagepin/shared/schemas';

const MUTATION_THROTTLE_MS = 250;

/** Re-renders once per animation frame after scroll, resize or a document size change. */
export function useFrameTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setTick((t) => t + 1);
      });
    };
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('scroll', schedule, opts);
    window.addEventListener('resize', schedule, opts);
    const ro = new ResizeObserver(schedule);
    ro.observe(document.documentElement);
    return () => {
      window.removeEventListener('scroll', schedule, opts);
      window.removeEventListener('resize', schedule, opts);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return tick;
}

/** Bumps a counter at most every 250 ms while the host page DOM changes. */
function useDomVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const mo = new MutationObserver(() => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        setVersion((v) => v + 1);
      }, MUTATION_THROTTLE_MS);
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    return () => {
      mo.disconnect();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);
  return version;
}

/**
 * Element lookup for every comment. Visibility is checked per frame by the caller,
 * because it changes with the viewport without any DOM mutation.
 */
export function useResolvedAnchors(comments: CommentDTO[]): Map<string, ResolveResult> {
  const domVersion = useDomVersion();
  return useMemo(() => {
    const map = new Map<string, ResolveResult>();
    for (const comment of comments) {
      map.set(comment.id, resolveAnchor(document, comment.anchor, { isVisible: () => true }));
    }
    return map;
  }, [comments, domVersion]);
}
