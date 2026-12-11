// Separate bundle (review-heic.js): a HEIC/HEIF decoder (libheif via heic-to, LGPL-3.0).
// It is large, so it loads only when someone adds an iPhone photo in a browser that
// cannot decode HEIC itself (everything except Safari).
import { heicTo } from 'heic-to';

export type HeicToJpeg = (file: Blob) => Promise<Blob>;

const convert: HeicToJpeg = (file) => heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });

(window as unknown as { __stagepinHeic?: HeicToJpeg }).__stagepinHeic = convert;
