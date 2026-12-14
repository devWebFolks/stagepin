import type { ReactNode } from 'react';
import { CircleCheckIcon, FileTextIcon } from 'lucide-react';
import type { ApprovalDTO, ProjectCommentRow, VersionDTO } from '@stagepin/shared/schemas';
import { href, navigate } from '../router';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime } from '@/lib/format';

export const reportPath = (projectId: string, round: number) => `/projects/${projectId}/rounds/${round}`;

/** "Dana", "Dana and Hugo", "Dana, Hugo and Iris". */
function nameList(approvals: ApprovalDTO[]): string {
  const names = [...new Set(approvals.map((a) => a.name))];
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Comments of the round that were written after the client had already approved it. */
function cameAfter(approvals: ApprovalDTO[], rows: ProjectCommentRow[]): number {
  const last = approvals.at(-1)?.approvedAt;
  return last ? rows.filter((r) => !r.archivedAt && r.createdAt > last).length : 0;
}

/** Who approved the round and when, and what that approval did not cover. */
export function ApprovalNote({ round, rows, children }: { round: VersionDTO; rows: ProjectCommentRow[]; children?: ReactNode }) {
  const approvals = round.approvals ?? [];
  const last = approvals.at(-1);
  if (!last) return null;
  const after = cameAfter(approvals, rows);
  return (
    <Alert role="note" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <CircleCheckIcon aria-hidden="true" />
      <div className="min-w-48 flex-1">
        <AlertTitle>
          {nameList(approvals)} approved {round.name}
        </AlertTitle>
        <AlertDescription>
          {formatDateTime(last.approvedAt)}
          {last.openComments > 0 && `, with ${last.openComments} open ${last.openComments === 1 ? 'comment' : 'comments'}`}
          {after > 0 && `. ${after} ${after === 1 ? 'comment' : 'comments'} came after that`}
        </AlertDescription>
      </div>
      {children}
    </Alert>
  );
}

export function ReportLink({ projectId, round }: { projectId: string; round: number }) {
  const to = reportPath(projectId, round);
  return (
    <a
      href={href(to)}
      className={buttonVariants({ variant: 'outline', size: 'sm' })}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      <FileTextIcon data-icon="inline-start" />
      Round report
    </a>
  );
}
