import { SCREENSHOT_MAX_BYTES } from './limits';

// Long-edge cap. 2000 px keeps text sharp on a retina capture of a laptop viewport.
export const MAX_EDGE = 2000;
export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const WEBP_QUALITY = 0.8;
const JPEG_QUALITY = 0.82;

export function isAcceptedImage(file: Blob): boolean {
  return ACCEPTED_TYPES.includes(file.type);
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Shrinks a screenshot before upload: at most 2000 px on the long edge, re-encoded as
 * WebP. Browsers that cannot encode WebP (Safari) fall back to JPEG. The original is
 * kept when it is already smaller than the re-encoded copy.
 */
export async function prepareScreenshot(file: Blob): Promise<Blob> {
  if (!isAcceptedImage(file)) throw new Error('Use a PNG, JPEG or WebP image');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  let out: Blob = file;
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
    if (encoded && (scale < 1 || encoded.size < file.size)) out = encoded;
  }
  bitmap.close();
  if (out.size > SCREENSHOT_MAX_BYTES) throw new Error('The image is larger than 5 MB');
  return out;
}
