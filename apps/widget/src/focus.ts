import type { RefObject } from 'preact';
import { useLayoutEffect } from 'preact/hooks';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Active element inside the shadow root, which document.activeElement hides behind the host. */
function activeIn(root: Node): Element | null {
  const r = root as Document | ShadowRoot;
  return r.activeElement ?? null;
}

function focusables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
}

/**
 * Keeps Tab and Shift+Tab inside the container while it is open, and moves focus back
 * to the element that had it when the container closes (spec section 8, accessibility).
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, options: { initial?: boolean | 'container'; onEscape?: () => void } = {}) {
  // Layout effect: the trap must be in place before the next key press, or Esc on a
  // nested dialog (the screenshot lightbox) would reach the panel behind it.
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const root = container.getRootNode();
    const previous = activeIn(root) as HTMLElement | null;
    if (options.initial !== false && !container.contains(activeIn(root))) {
      const first = options.initial === 'container' ? undefined : focusables(container)[0];
      (first ?? container).focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && options.onEscape) {
        e.preventDefault();
        e.stopPropagation();
        options.onEscape();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables(container);
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const current = activeIn(root);
      if (e.shiftKey && (current === first || current === container || !container.contains(current))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (current === last || !container.contains(current))) {
        e.preventDefault();
        first.focus();
      }
    };
    container.addEventListener('keydown', onKey);
    return () => {
      container.removeEventListener('keydown', onKey);
      // Unless focus has already gone on to something else.
      const current = activeIn(root);
      if (current && !container.contains(current)) return;
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
}
