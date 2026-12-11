// Lazy loader for review-capture.js, which sits next to review.js. Keeps the DOM
// renderer out of the main bundle until a reviewer turns the automatic screenshot on.
import type { CapturePin, CaptureViewport } from './capture-page';
import { loadSibling } from './lazy';

/** Starts loading the capture bundle; safe to call many times. */
export function loadCapture(): Promise<CaptureViewport> {
  return loadSibling<CaptureViewport>('review-capture.js', '__stagepinCapture');
}

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

/** Screenshot of the visible viewport without the widget, with the commented element outlined
 * and the given comment pins drawn on top. */
export async function captureViewport(host: HTMLElement, mark?: Element | null, pins: CapturePin[] = []): Promise<Blob> {
  const capture = await loadCapture();
  await nextFrame();
  return capture(host, mark?.isConnected ? mark.getBoundingClientRect() : null, pins);
}
