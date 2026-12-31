// Separate bundle (review-capture.js), loaded when it is first needed, at the latest when Comment
// mode is turned on: the automatic screenshot, adding and opening files, the browser and device a
// comment is written on, what the pins need to know about the page (cover.ts, reveal.ts), why a page
// does not open in the responsive view and the emoji.
// The screenshot draws the visible part of the page without a browser prompt, so it works on mobile too.
import { frameBlock } from '@stagepin/shared/framing';
import { openFile } from '@stagepin/shared/open-file';
import { isCovered } from './cover';
import { captureContext } from './context';
import { renderComputed } from './capture-fallback';
import { freezePage } from './capture-freeze';
import { EMOJI } from './emoji';
import { MAX_EDGE, prepareScreenshot } from './image';
import { prepareFile } from './prepare-file';
import { reveal } from './reveal';

/**
 * Takes the page as it is at the moment of the call and draws it afterwards.
 * mark: the commented element, outlined on the image.
 * room: the strips of the window that the widget has taken from the page, cut off.
 */
type CaptureViewport = (exclude: Element, mark?: Element | null, room?: { left: number; bottom: number }) => Promise<Blob>;

const MARK_COLOR = '#1f5fe0';

const captureViewport: CaptureViewport = async (exclude, mark, room = { left: 0, bottom: 0 }) => {
  const width = document.documentElement.clientWidth || window.innerWidth;
  const height = window.innerHeight;
  const scale = Math.min(window.devicePixelRatio || 1, 2, MAX_EDGE / Math.max(width, height));
  // Measured now: the page may move on while the image is being drawn.
  const box = mark?.isConnected ? mark.getBoundingClientRect() : null;
  let canvas: HTMLCanvasElement;
  try {
    canvas = await freezePage(exclude, room.left)(scale);
  } catch (err) {
    console.warn('[stagepin] exact screenshot failed, using the simpler one', err);
    canvas = await renderComputed(exclude, scale);
  }
  const ctx = canvas.getContext('2d');
  if (ctx && box && box.width > 0 && box.height > 0) {
    const k = canvas.width / width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = MARK_COLOR;
    ctx.lineWidth = 3 * k;
    ctx.strokeRect(box.left * k, box.top * k, box.width * k, box.height * k);
  }
  if (room.left || room.bottom) {
    const k = canvas.width / width;
    const page = document.createElement('canvas');
    page.width = canvas.width - Math.round(room.left * k);
    page.height = canvas.height - Math.round(room.bottom * k);
    page.getContext('2d')!.drawImage(canvas, page.width - canvas.width, 0);
    canvas = page;
  }
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render the screenshot'))), 'image/png'),
  );
};

/** Asks a page of this site once more for its headers. Another site does not answer, and this rejects. */
const whyBlocked = async (url: string) => frameBlock((await fetch(url, { method: 'HEAD', cache: 'no-store' })).headers, location.host);

const tools = { captureViewport, captureContext, prepareScreenshot, prepareFile, openFile, isCovered, reveal, EMOJI, whyBlocked };
export type PageTools = typeof tools;

Object.assign(window, { __stagepinPage: tools });
