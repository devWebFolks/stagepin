// Lazy loader for review-capture.js, which sits next to review.js. Keeps the page
// renderer out of the main bundle until a reviewer opens the composer.
import type { CaptureViewport } from './capture-page';
import { loadSibling } from './lazy';

/**
 * Resolves inside an animation frame, after the page's own animation callbacks: a WebGL
 * canvas can only be read in the frame it was drawn in.
 */
function lateInFrame<T>(run: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const go = () => {
      try {
        resolve(run());
      } catch (err) {
        reject(err);
      }
    };
    // The timeout lets the page queue its next callback first, so ours comes after it.
    requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(go)));
  });
}

/** Screenshot of the visible viewport without the widget, with the commented element outlined. */
export async function captureViewport(host: HTMLElement, mark: Element | null, room: { left: number; bottom: number }): Promise<Blob> {
  const capture = await loadSibling<CaptureViewport>('review-capture.js', '__stagepinCapture');
  // Wrapped, or the promise would wait for the drawing inside the frame.
  const { shot } = await lateInFrame(() => ({ shot: capture(host, mark, room) }));
  return shot;
}
