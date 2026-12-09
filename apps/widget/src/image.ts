import { SCREENSHOT_MAX_BYTES } from './limits';

export const MAX_EDGE = 2560;
export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function isAcceptedImage(file: Blob): boolean {
  return ACCEPTED_TYPES.includes(file.type);
}

/** Downscales to at most 2560 px on the long edge before upload. */
export async function prepareScreenshot(file: Blob): Promise<Blob> {
  if (!isAcceptedImage(file)) throw new Error('Use a PNG, JPEG or WebP image');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  let out: Blob = file;
  if (scale < 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    out = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not resize the image'))), file.type, 0.9),
    );
  }
  bitmap.close();
  if (out.size > SCREENSHOT_MAX_BYTES) throw new Error('The image is larger than 5 MB');
  return out;
}
