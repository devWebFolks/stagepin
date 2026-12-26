import type { HeicToJpeg } from './heic-page';
import { loadSibling } from './lazy';
import { ATTACHMENTS_MAX_BYTES } from '@stagepin/shared/attachments';

// Long-edge cap. 2000 px keeps text sharp on a retina capture of a laptop viewport.
export const MAX_EDGE = 2000;
/** What counts as an image. Everything is re-encoded to WebP (or JPEG) before upload. */
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/heic', 'image/heif'];
const ACCEPTED_EXTENSIONS = /\.(png|jpe?g|webp|avif|heic|heif)$/i;
/** Formats the API stores as they are; anything else must be re-encoded first. */
const STORABLE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const WEBP_QUALITY = 0.8;
const JPEG_QUALITY = 0.82;

function nameOf(file: Blob): string {
  return file instanceof File ? file.name : '';
}

// Some systems report HEIC and AVIF files with an empty type, so the name counts too.
export function isAcceptedImage(file: Blob): boolean {
  return ACCEPTED_TYPES.includes(file.type) || (file.type === '' && ACCEPTED_EXTENSIONS.test(nameOf(file)));
}

function isStorableImage(file: Blob): boolean {
  return STORABLE_TYPES.includes(file.type);
}

function isHeic(file: Blob): boolean {
  return /^image\/hei[cf]$/.test(file.type) || /\.hei[cf]$/i.test(nameOf(file));
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Decodes with the browser; HEIC falls back to the on-demand decoder where needed. */
async function decode(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (err) {
    if (!isHeic(file)) throw new Error('This browser cannot read that image. Try PNG, JPEG or WebP.');
    const toJpeg = await loadSibling<HeicToJpeg>('review-heic.js', '__stagepinHeic').catch(() => {
      throw new Error('Could not load the HEIC converter. Try a JPEG or PNG instead.');
    });
    return createImageBitmap(await toJpeg(file));
  }
}

/**
 * Shrinks an image before upload: at most 2000 px on the long edge, re-encoded as
 * WebP. Browsers that cannot encode WebP (Safari) fall back to JPEG. A PNG, JPEG or
 * WebP original is kept when it is already smaller than the re-encoded copy.
 */
export async function prepareScreenshot(file: Blob): Promise<Blob> {
  if (!isAcceptedImage(file)) throw new Error('Use a PNG, JPEG, WebP, AVIF or HEIC image');
  if (file.size > ATTACHMENTS_MAX_BYTES) throw new Error('The image is larger than 10 MB');
  const bitmap = await decode(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  const storable = isStorableImage(file);
  let out: Blob | null = storable ? file : null;
  if (ctx) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let encoded = await encode(canvas, 'image/webp', WEBP_QUALITY);
    // An unsupported type silently yields PNG, so check what came back.
    if (encoded?.type !== 'image/webp') {
      // JPEG has no alpha: put the image on white first.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      encoded = await encode(canvas, 'image/jpeg', JPEG_QUALITY);
      if (encoded?.type !== 'image/jpeg') encoded = null;
    }
    if (encoded && (!storable || scale < 1 || encoded.size < file.size)) out = encoded;
  }
  bitmap.close();
  if (!out) throw new Error('Could not convert the image');
  if (out.size > ATTACHMENTS_MAX_BYTES) throw new Error('The image is larger than 10 MB');
  return out;
}
