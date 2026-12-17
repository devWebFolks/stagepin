import type { ProjectCommentRow, UpdateProjectCommentInput } from '@stagepin/shared/schemas';

/** The statuses people see. In the API "in review" is a mark on an open comment. */
export const STATUSES = ['open', 'review', 'resolved'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABELS: Record<Status, string> = { open: 'Open', review: 'In review', resolved: 'Resolved' };

export const statusOf = (r: ProjectCommentRow): Status => (r.inReview ? 'review' : r.status);

/** The change that takes a comment from its status to another one. */
export function changeTo(r: ProjectCommentRow, to: Status): UpdateProjectCommentInput {
  if (to === 'resolved') return { status: 'resolved' };
  const reopen = r.status === 'resolved' ? { status: 'open' as const } : {};
  return to === 'review' ? { ...reopen, inReview: true } : r.status === 'resolved' ? reopen : { inReview: false };
}
