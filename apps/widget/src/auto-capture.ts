// Lazy loader for review-capture.js, which sits next to review.js. Keeps the DOM
// renderer out of the main bundle until a reviewer turns the automatic screenshot on.
import type { CaptureViewport } from './capture-page';

// document.currentScript is only set while review.js first runs, so read it now.
const ownSrc = (() => {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement && current.src) return current.src;
  return document.querySelector<HTMLScriptElement>('script[data-project]')?.src ?? '';
})();

let loading: Promise<CaptureViewport> | null = null;

export function captureUrl(src: string = ownSrc): string {
  return new URL('review-capture.js', src || location.href).toString();
}

/** Starts loading the capture bundle; safe to call many times. */
export function loadCapture(): Promise<CaptureViewport> {
  const w = window as unknown as { __stagepinCapture?: CaptureViewport };
  if (w.__stagepinCapture) return Promise.resolve(w.__stagepinCapture);
  if (!loading) {
    loading = new Promise<CaptureViewport>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = captureUrl();
      script.async = true;
      script.onload = () =>
        w.__stagepinCapture ? resolve(w.__stagepinCapture) : reject(new Error('Screenshot module did not load'));
      script.onerror = () => reject(new Error('Screenshot module did not load'));
      document.head.appendChild(script);
    }).catch((err) => {
      loading = null; // allow a retry on the next attempt
      throw err;
    });
  }
  return loading;
}

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

/** Screenshot of the visible viewport without the widget, with the commented element outlined. */
export async function captureViewport(host: HTMLElement, mark?: Element | null): Promise<Blob> {
  const capture = await loadCapture();
  await nextFrame();
  return capture(host, mark?.isConnected ? mark.getBoundingClientRect() : null);
}
