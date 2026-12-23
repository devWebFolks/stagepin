// Lazy loader for review-capture.js, which sits next to review.js. Keeps the page
// renderer out of the main bundle until Comment mode is on.
import type { PageTools } from './capture-page';
import { loadSibling } from './lazy';

export const loadPageTools = () => loadSibling<PageTools>('review-capture.js', '__stagepinPage');

/** The browser and device, see context.ts. A comment can do without it. */
export const captureContext = (beside: number) =>
  loadPageTools()
    .then((tools) => tools.captureContext(beside))
    .catch(() => undefined);

/** Makes an image fit for sending, see image.ts. */
export const prepareScreenshot = async (file: Blob): Promise<Blob> => (await loadPageTools()).prepareScreenshot(file);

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
  const tools = await loadPageTools();
  // Wrapped, or the promise would wait for the drawing inside the frame.
  const { shot } = await lateInFrame(() => ({ shot: tools.captureViewport(host, mark, room) }));
  return shot;
}
