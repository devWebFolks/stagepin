// Responsive view: the page opens once more in a frame as wide as a phone or a tablet, so its
// own media queries apply. The widget runs on both sides. Outside are the bar and the sidebar;
// inside are the pins, the composer and the threads. The two keep in step through messages.
import { BRAND } from '@stagepin/shared/brand';
import { useEffect, useRef } from 'preact/hooks';
import type { PlacementStatus } from './panel';

export const FRAME_NAME = `${BRAND.slug}-responsive`;

/** The page a recording goes on to, see record-trail.ts. The widget does not start in it. */
export const RECORDING_FRAME = `${BRAND.slug}-recording`;

/** True for the widget inside the frame. */
export const inFrame = (() => {
  try {
    return window.name === FRAME_NAME && window.parent !== window && window.parent.location.origin === location.origin;
  } catch {
    return false;
  }
})();

export type FramedPage = { path: string; url: string };

export type FrameMessage =
  // Either way: comments were changed here; the guest gave a name.
  | { type: 'changed' }
  | { type: 'session' }
  // To the frame.
  | { type: 'state'; commenting: boolean; resolvedPins: boolean; highlighted: string | null }
  | { type: 'select'; id: string | null }
  // From the frame.
  | { type: 'page'; page: FramedPage }
  | { type: 'mode'; commenting: boolean }
  | { type: 'selected'; id: string | null }
  | { type: 'statuses'; statuses: Record<string, PlacementStatus> };

export function tell(other: Window | null | undefined, message: FrameMessage): void {
  other?.postMessage({ [FRAME_NAME]: message }, location.origin);
}

/** Calls back with what the widget in the other window says. */
export function useMessages(other: () => Window | null | undefined, onMessage: (message: FrameMessage) => void): void {
  const handler = useRef(onMessage);
  handler.current = onMessage;
  useEffect(() => {
    const onEvent = (e: MessageEvent) => {
      if (e.origin !== location.origin || !e.source || e.source !== other()) return;
      const message = (e.data as Record<string, FrameMessage> | null)?.[FRAME_NAME];
      if (message) handler.current(message);
    };
    window.addEventListener('message', onEvent);
    return () => window.removeEventListener('message', onEvent);
  }, []);
}

// ---- the open view survives a reload of the tab ----

const KEY = `${BRAND.slug}:responsive`;
/** Narrower windows are phones and tablets already. Keep in step with `.wide-only` in styles.ts. */
const MIN_WINDOW = 768;

export type Responsive = { width: number; src: string };

/** Saved only once the framed page has answered: a page that breaks out of frames would reload for ever. */
export function saveResponsive(view: Responsive | null): void {
  try {
    if (view) window.sessionStorage.setItem(KEY, JSON.stringify({ ...view, at: location.pathname }));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked; the view then closes with the page.
  }
}

/** The view that was open on this page before a reload. */
export function takeResponsive(): Responsive | null {
  if (inFrame) return null;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as (Responsive & { at: string }) | null;
    saveResponsive(null);
    if (!saved || saved.at !== location.pathname || window.innerWidth < MIN_WINDOW) return null;
    if (new URL(saved.src).origin !== location.origin) return null;
    return { width: clampWidth(saved.width), src: saved.src };
  } catch {
    return null;
  }
}

export const MIN_WIDTH = 280;
export const MAX_WIDTH = 1600;
export const clampWidth = (width: number) => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width || MIN_WIDTH)));
