// The pictures and files of a comment. No zod, so the widget can import this without the schema library.

/** How many images and files a reviewer can add to one comment; the automatic screenshot is not counted. */
export const MAX_ATTACHMENTS = 5;

/** What all of them may take together, and so what one may. */
export const ATTACHMENTS_MAX_BYTES = 10 * 1024 * 1024;

export type Attachment = {
  /** Path under the comment's own route, such as `images/0` or `screenshot`. */
  path: string;
  /** `Image 2`, or `Screenshot` for the automatic one. */
  label: string;
};

/** The images a reviewer added to a comment or a reply, in their order. */
export function imagesOf(comment: { imageCount?: number }): Attachment[] {
  return Array.from({ length: comment.imageCount ?? 0 }, (_, i) => ({ path: `images/${i}`, label: `Image ${i + 1}` }));
}

/** The automatic screenshot: a record of the page for the team, kept apart from what the reviewer added. */
export const SCREENSHOT: Attachment = { path: 'screenshot', label: 'Screenshot' };

/** A file that is not a picture shown in the comment. */
export type FileDTO = {
  /** Path under the comment's own route, such as `files/2`. */
  path: string;
  name: string;
  /** In bytes. */
  size: number;
};

/** Files a browser shows by itself. */
const SHOWN = /\.(pdf|gif|mp4|m4v|mov|webm)$/i;

/** Whether a browser shows the file by itself; the others are only saved. */
export const isShown = (name: string): boolean => SHOWN.test(name);

/**
 * Files that are only saved. Web pages, programs and Office files with macros are not taken, nor is
 * 7z: what is in it cannot be listed, see file-check.ts.
 */
const SAVED = new Set(
  (
    'doc docx odt rtf pages txt md xls xlsx ods csv tsv numbers ppt pptx odp key zip rar json xml ' +
    'svg ai eps psd fig sketch xd tif tiff bmp ttf otf woff woff2 mp3 m4a wav avi mkv'
  ).split(' '),
);

/** `pdf` for `Brief.PDF`; empty when there is none. */
export function extensionOf(name: string): string {
  return /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
}

/** Whether files with this extension can be added. Images are known by what is in them. */
export const isFileType = (extension: string): boolean => SAVED.has(extension) || isShown(`.${extension}`);

/** "640 KB", "2.4 MB". */
export function fileSize(bytes: number): string {
  const kb = Math.max(1, Math.round(bytes / 1024));
  return kb < 1024 ? `${kb} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}
