// Runs on every page of a host where comments are on. Small on purpose: it asks whether this
// page belongs to a site, and only then brings in the widget.
import { BRAND } from '@stagepin/shared/brand';
import type { Message } from './state';

/** Keep in step with FRAME_NAME in apps/widget/src/frame.ts. */
const RESPONSIVE_FRAME = `${BRAND.slug}-responsive`;

const send = (message: Message) => chrome.runtime.sendMessage<Message, unknown>(message);

/** The site has the head script: two widgets on one page would get in each other's way. */
const hasScript = () => document.querySelector('script[data-project][src*="review.js"]') !== null;

async function run(): Promise<void> {
  if (window.__stagepinProject || hasScript()) return;
  // Frames inside the page are not the page, apart from the widget's own Responsive view.
  if (window !== window.top && window.name !== RESPONSIVE_FRAME) return;
  const projectKey = await send({ type: 'start' });
  if (typeof projectKey !== 'string' || window.__stagepinProject) return;
  window.__stagepinProject = projectKey;
  await send({ type: 'load', file: 'review.js' });
}

run().catch(() => {
  // The extension was updated or removed under an open page: leave the page alone.
});

declare global {
  interface Window {
    /** Read by the widget (apps/widget/src/main.tsx). Only this isolated world sees it. */
    __stagepinProject?: string;
  }
}
