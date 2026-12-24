import { CircleCheckIcon, CircleIcon, ContrastIcon, type LucideIcon } from 'lucide-react';
import type { ProjectCommentRow, UpdateProjectCommentInput } from '@stagepin/shared/schemas';

/** The statuses people see. In the API "in work" is a mark on an open comment, under its older name "in review". */
export const STATUSES = ['open', 'review', 'resolved'] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABELS: Record<Status, string> = { open: 'Open', review: 'In work', resolved: 'Resolved' };

/** Each status has an icon besides its colour, for those who do not tell the colours apart. */
export const STATUS_LOOKS: Record<Status, { Icon: LucideIcon; icon: string; badge: string }> = {
  open: { Icon: CircleIcon, icon: 'text-primary', badge: 'bg-primary/10 text-primary' },
  review: { Icon: ContrastIcon, icon: 'text-work', badge: 'bg-work-soft text-work' },
  resolved: { Icon: CircleCheckIcon, icon: 'text-done', badge: 'bg-done-soft text-done' },
};

export const statusOf = (r: ProjectCommentRow): Status => (r.inReview ? 'review' : r.status);

/** The change that takes a comment from its status to another one. */
export function changeTo(r: ProjectCommentRow, to: Status): UpdateProjectCommentInput {
  if (to === 'resolved') return { status: 'resolved' };
  const reopen = r.status === 'resolved' ? { status: 'open' as const } : {};
  return to === 'review' ? { ...reopen, inReview: true } : r.status === 'resolved' ? reopen : { inReview: false };
}
