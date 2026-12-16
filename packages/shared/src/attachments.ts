// The pictures of a comment. No zod, so the widget can import this without the schema library.

/** How many images a reviewer can add to one comment; the automatic screenshot is not counted. */
export const MAX_IMAGES = 5;

export type Attachment = {
  /** Path under the comment's own route, such as `images/0` or `screenshot`. */
  path: string;
  /** `Image 2`, or `Screenshot` for the automatic one. */
  label: string;
};

/** Added images first, in their order, then the automatic screenshot, which arrives a moment later. */
export function attachmentsOf(comment: { imageCount?: number; hasScreenshot: boolean }): Attachment[] {
  const list = Array.from({ length: comment.imageCount ?? 0 }, (_, i) => ({ path: `images/${i}`, label: `Image ${i + 1}` }));
  return comment.hasScreenshot ? [...list, { path: 'screenshot', label: 'Screenshot' }] : list;
}
