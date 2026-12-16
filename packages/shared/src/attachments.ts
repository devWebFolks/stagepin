// The pictures of a comment. No zod, so the widget can import this without the schema library.

/** How many images a reviewer can add to one comment; the automatic screenshot is not counted. */
export const MAX_IMAGES = 5;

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
