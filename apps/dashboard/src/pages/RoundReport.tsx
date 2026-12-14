import { useEffect, useState } from 'react';
import { ArrowLeftIcon, PrinterIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import type {
  ProjectCommentRow,
  ProjectCommentsResponse,
  ProjectDTO,
  ProjectResponse,
  VersionDTO,
  VersionsResponse,
} from '@stagepin/shared/schemas';
import { api } from '../api';
import { href, navigate } from '../router';
import { ApprovalNote } from './round-approval';
import { ErrorText, PageHeader, TableSkeleton } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText } from '@/lib/errors';
import { formatDay } from '@/lib/format';

type Data = { project: ProjectDTO; round: VersionDTO; rows: ProjectCommentRow[] };

/** What was asked for in a round, what was done, and who approved it. Made to be printed or saved as PDF. */
export function RoundReport({ id, number }: { id: string; number: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    Promise.all([
      api<ProjectResponse>('GET', `/projects/${id}`),
      api<VersionsResponse>('GET', `/projects/${id}/versions`),
      api<ProjectCommentsResponse>('GET', `/projects/${id}/comments`),
    ])
      .then(([{ project }, { versions }, { comments }]) => {
        if (!alive) return;
        const round = versions.find((v) => v.number === number);
        if (!round) return setError('This project has no such round');
        setData({ project, round, rows: comments.filter((c) => c.versionNumber === number && !c.archivedAt) });
      })
      .catch((err) => alive && setError(errorText(err, 'Could not load the report')));
    return () => {
      alive = false;
    };
  }, [id, number]);

  // The browser names the saved PDF after the page's title.
  const title = data && `${data.project.name}, ${data.round.name} report`;
  useEffect(() => {
    if (!title) return;
    document.title = title;
    return () => {
      document.title = BRAND.name;
    };
  }, [title]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <TableSkeleton />;

  const { project, round, rows } = data;
  const byNumber = [...rows].sort((a, b) => a.number - b.number);
  const done = byNumber.filter((r) => r.status === 'resolved');
  const open = byNumber.filter((r) => r.status === 'open');

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <a
          href={href(`/projects/${id}`)}
          className="inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 print:hidden"
          onClick={(e) => {
            e.preventDefault();
            navigate(`/projects/${id}`);
          }}
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          {project.name}
        </a>
        <PageHeader
          title={`${round.name} report`}
          description={`${project.name}. Started ${formatDay(round.createdAt)}. ${done.length} done, ${open.length} still open.`}
          action={
            <Button className="print:hidden" onClick={() => window.print()}>
              <PrinterIcon data-icon="inline-start" />
              Print or save as PDF
            </Button>
          }
        />
      </div>
      {round.approvals?.length ? (
        <ApprovalNote round={round} rows={rows} />
      ) : (
        <p className="text-sm text-muted-foreground">No client has approved this round.</p>
      )}
      <ReportTable title="Done" empty="No comments were resolved in this round." rows={done} />
      <ReportTable title="Still open" empty="Nothing is left open in this round." rows={open} />
    </section>
  );
}

function ReportTable({ title, empty, rows }: { title: string; empty: string; rows: ProjectCommentRow[] }) {
  const resolved = rows[0]?.status === 'resolved';
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">
        {title} <span className="font-normal text-muted-foreground tabular-nums">{rows.length}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12 pl-4">#</TableHead>
                <TableHead className="min-w-64">Comment</TableHead>
                <TableHead>Asked by</TableHead>
                {resolved && <TableHead className="pr-4">Resolved by</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className="break-inside-avoid align-top">
                  <TableCell className="pl-4 text-muted-foreground tabular-nums">{r.number}</TableCell>
                  <TableCell className="max-w-prose whitespace-normal">
                    <p className="break-words whitespace-pre-wrap">{r.body}</p>
                    <p className="mt-0.5 font-mono text-xs break-all text-muted-foreground">{r.pagePath}</p>
                  </TableCell>
                  <TableCell>
                    <Person name={r.authorName} date={r.createdAt} />
                  </TableCell>
                  {resolved && (
                    <TableCell className="pr-4">
                      <Person name={r.resolvedBy?.name ?? 'Team'} date={r.resolvedAt ?? null} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function Person({ name, date }: { name: string; date: string | null }) {
  return (
    <>
      <p>{name}</p>
      {date && <p className="mt-0.5 text-xs text-muted-foreground">{formatDay(date)}</p>}
    </>
  );
}
