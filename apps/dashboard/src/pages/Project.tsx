import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowLeftIcon,
  CircleCheckIcon,
  CircleXIcon,
  ExternalLinkIcon,
  LinkIcon,
  Loader2Icon,
  MessageSquareIcon,
  PlusIcon,
  RotateCcwIcon,
  XIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type {
  CreateReviewLinkResponse,
  ProjectCommentRow,
  ProjectCommentsResponse,
  UpdateProjectCommentInput,
  InstallCheckResponse,
  ProjectDTO,
  ProjectResponse,
  ReviewLinkDTO,
  ReviewLinksResponse,
} from '@stagepin/shared/schemas';
import { normalizeHost } from '@stagepin/shared/schemas';
import { api, RequestError, WIDGET_URL } from '../api';
import { href, navigate } from '../router';
import { CopyButton } from '@/components/copy-button';
import { EmptyState, ErrorText, PageHeader, TableSkeleton } from '@/components/page';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatDateTime, formatDay, formatRelative, formatTime } from '@/lib/format';

export type Tab = 'setup' | 'links' | 'comments';

function errorText(err: unknown, fallback: string): string {
  // Validation messages arrive as "field.path: message"; people need only the message.
  return err instanceof RequestError ? err.message.replace(/^[\w.]+: /, '') : fallback;
}

export function ProjectPage({ id, tab }: { id: string; tab: Tab }) {
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ProjectResponse>('GET', `/projects/${id}`)
      .then((d) => setProject(d.project))
      .catch((err) => setError(errorText(err, 'Could not load the project')));
  }, [id]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!project) return <TableSkeleton rows={4} />;

  const go = (t: Tab) => navigate(t === 'setup' ? `/projects/${id}` : `/projects/${id}/${t}`);
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <a
          href={href('/projects')}
          className="inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={(e) => {
            e.preventDefault();
            navigate('/projects');
          }}
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          All projects
        </a>
        <PageHeader
          title={project.name}
          description={
            project.openComments > 0
              ? `${project.openComments} open ${project.openComments === 1 ? 'comment' : 'comments'}`
              : 'No open comments'
          }
        />
      </div>
      <Tabs value={tab} onValueChange={(value) => go(value as Tab)}>
        <TabsList variant="line" className="w-full justify-start border-b pb-1">
          <TabsTrigger value="setup" className="flex-none px-3">
            Setup
          </TabsTrigger>
          <TabsTrigger value="links" className="flex-none px-3">
            Review links
          </TabsTrigger>
          <TabsTrigger value="comments" className="flex-none px-3">
            Comments
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'setup' && <Setup project={project} onChange={setProject} />}
      {tab === 'links' && <ReviewLinks project={project} />}
      {tab === 'comments' && <Comments project={project} />}
    </section>
  );
}

/** A numbered step of the setup: what to do, then the control that does it. */
function Step({ n, title, description, children }: { n: number; title: string; description: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="flex size-6 flex-none items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground tabular-nums">
            {n}
          </span>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

function Setup({ project, onChange }: { project: ProjectDTO; onChange: (p: ProjectDTO) => void }) {
  const [hosts, setHosts] = useState(project.allowedHosts);
  const [newHost, setNewHost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checkUrl, setCheckUrl] = useState(project.allowedHosts[0] ? `https://${project.allowedHosts[0]}/` : '');
  const [check, setCheck] = useState<InstallCheckResponse | null>(null);
  const [checking, setChecking] = useState(false);

  const snippet = `<script defer src="${WIDGET_URL}" data-project="${project.publicKey}"></script>`;

  const save = async (next: string[]) => {
    setError(null);
    try {
      const { project: updated } = await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { allowedHosts: next });
      setHosts(updated.allowedHosts);
      onChange(updated);
      toast.success('Staging hosts saved');
    } catch (err) {
      setError(errorText(err, 'Could not save the hosts'));
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const host = normalizeHost(newHost);
    if (!host) return;
    if (!hosts.includes(host)) await save([...hosts, host]);
    setNewHost('');
  };

  const runCheck = async (e: FormEvent) => {
    e.preventDefault();
    setCheck(null);
    setChecking(true);
    try {
      setCheck(await api<InstallCheckResponse>('POST', `/projects/${project.id}/install-check`, { url: checkUrl }));
    } catch (err) {
      setCheck({ installed: false, reason: errorText(err, 'Check failed') });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Step
        n={1}
        title="Staging hosts"
        description={
          <>
            Exact hostnames where the widget may run, for example <code className="font-mono text-xs">acme.webflow.io</code>. No
            wildcards. The widget renders nothing on any other host, including production.
          </>
        }
      >
        {hosts.length > 0 && (
          <ul data-testid="hosts" className="flex flex-wrap gap-2">
            {hosts.map((h) => (
              <li key={h}>
                <Badge variant="secondary" className="h-7 gap-1 pr-1 font-mono font-normal">
                  {h}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-5 rounded-full"
                    aria-label={`Remove ${h}`}
                    onClick={() => save(hosts.filter((x) => x !== h))}
                  >
                    <XIcon />
                  </Button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-64 flex-1 flex-col gap-2">
            <Label htmlFor="new-host">Add staging host</Label>
            <Input
              id="new-host"
              value={newHost}
              placeholder="acme.webflow.io or https://acme.webflow.io/"
              onChange={(e) => setNewHost(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            <PlusIcon data-icon="inline-start" />
            Add
          </Button>
        </form>
        {error && <ErrorText>{error}</ErrorText>}
      </Step>

      <Step n={2} title="Embed snippet" description="Paste into site-wide head code and publish to staging.">
        <pre data-testid="snippet" className="overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
          <code>{snippet}</code>
        </pre>
        <div>
          <CopyButton text={snippet} label="Copy snippet" />
        </div>
      </Step>

      <Step n={3} title="Install check" description="We load the staging page and look for the snippet.">
        <form onSubmit={runCheck} className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-64 flex-1 flex-col gap-2">
            <Label htmlFor="check-url">Staging page URL</Label>
            <Input id="check-url" type="url" required value={checkUrl} onChange={(e) => setCheckUrl(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={checking} aria-busy={checking}>
            {checking && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
            {checking ? 'Checking…' : 'Check'}
          </Button>
        </form>
        {checking && (
          <p className="text-sm text-muted-foreground" role="status">
            Loading the staging page and looking for the snippet…
          </p>
        )}
        {check &&
          (check.installed ? (
            <Alert>
              <CircleCheckIcon className="text-emerald-600" />
              <AlertTitle>The snippet is installed.</AlertTitle>
              <AlertDescription>Open the staging site and sign in with ?stagepin=signin, or send a review link.</AlertDescription>
            </Alert>
          ) : (
            <Alert variant="destructive">
              <CircleXIcon />
              <AlertTitle>Not found</AlertTitle>
              <AlertDescription>{check.reason}</AlertDescription>
            </Alert>
          ))}
      </Step>
    </div>
  );
}

function ReviewLinks({ project }: { project: ProjectDTO }) {
  const [links, setLinks] = useState<ReviewLinkDTO[] | null>(null);
  const [label, setLabel] = useState('');
  const [targetUrl, setTargetUrl] = useState(project.allowedHosts[0] ? `https://${project.allowedHosts[0]}/` : '');
  const [created, setCreated] = useState<CreateReviewLinkResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toRevoke, setToRevoke] = useState<ReviewLinkDTO | null>(null);

  useEffect(() => {
    api<ReviewLinksResponse>('GET', `/projects/${project.id}/review-links`)
      .then((d) => setLinks(d.links))
      .catch((err) => setError(errorText(err, 'Could not load review links')));
  }, [project.id]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<CreateReviewLinkResponse>('POST', `/projects/${project.id}/review-links`, { label, targetUrl });
      setCreated(res);
      setLinks((prev) => [res.link, ...(prev ?? [])]);
      setLabel('');
    } catch (err) {
      setError(errorText(err, 'Could not create the link'));
    }
  };

  const revoke = async (link: ReviewLinkDTO) => {
    setToRevoke(null);
    try {
      const res = await api<ReviewLinksResponse>('PATCH', `/projects/${project.id}/review-links/${link.id}`, { revoked: true });
      setLinks(res.links);
      toast.success(`"${link.label}" revoked`);
    } catch (err) {
      setError(errorText(err, 'Could not revoke the link'));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>New review link</h2>
          </CardTitle>
          <CardDescription>
            A link opens the staging page with commenting on, for people without an account. They only enter a name. Revoke a
            link to take that access away.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form onSubmit={create} className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-52 flex-1 flex-col gap-2">
              <Label htmlFor="link-label">Label</Label>
              <Input
                id="link-label"
                required
                maxLength={120}
                placeholder="Client review, round 1"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
            <div className="flex min-w-52 flex-1 flex-col gap-2">
              <Label htmlFor="link-target">Target page URL</Label>
              <Input id="link-target" type="url" required value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} />
            </div>
            <Button type="submit">
              <LinkIcon data-icon="inline-start" />
              Create link
            </Button>
          </form>
          {error && <ErrorText>{error}</ErrorText>}
          {created && (
            <Alert role="status">
              <CircleCheckIcon className="text-emerald-600" />
              <AlertTitle>
                Link for <strong>{created.link.label}</strong> is ready
              </AlertTitle>
              <AlertDescription className="flex flex-col gap-2">
                You can copy it again any time from the table below.
                <code data-testid="review-url" className="block rounded-md border bg-muted/50 p-2 font-mono text-xs break-all text-foreground">
                  {created.url}
                </code>
                <span>
                  <CopyButton text={created.url} label="Copy link" />
                </span>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {links === null ? (
        !error && <TableSkeleton />
      ) : links.length === 0 ? (
        <EmptyState icon={<LinkIcon />} title="No review links yet">
          Create one above and send it to the client.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Label</TableHead>
                <TableHead>Guests</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {links.map((l) => (
                <TableRow key={l.id} className={l.revokedAt ? 'text-muted-foreground' : undefined}>
                  <TableCell className="pl-4 font-medium">{l.label}</TableCell>
                  <TableCell className="max-w-64 whitespace-normal">
                    {l.guests.length === 0 ? (
                      <span className="text-muted-foreground">None yet</span>
                    ) : (
                      l.guests.map((g) => g.displayName ?? 'Unnamed guest').join(', ')
                    )}
                  </TableCell>
                  <TableCell>{l.revokedAt ? <Badge variant="secondary">Revoked</Badge> : <Badge variant="outline">Active</Badge>}</TableCell>
                  <TableCell className="text-muted-foreground" title={formatDateTime(l.createdAt)}>
                    {formatDay(l.createdAt)}
                  </TableCell>
                  <TableCell className="pr-4">
                    <div className="flex items-center justify-end gap-1">
                      {l.url ? (
                        <CopyButton text={l.url} label="Copy link" />
                      ) : l.revokedAt ? null : (
                        <span className="text-sm text-muted-foreground" title="Created before links were stored. Create a new one.">
                          Not available
                        </span>
                      )}
                      {!l.revokedAt && (
                        <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setToRevoke(l)}>
                          Revoke
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <AlertDialog open={toRevoke !== null} onOpenChange={(open) => !open && setToRevoke(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke "{toRevoke?.label}"?</AlertDialogTitle>
            <AlertDialogDescription>Every guest who joined through it loses access. Their comments stay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => toRevoke && revoke(toRevoke)}>
              Revoke link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** An icon button with its name in a tooltip and for screen readers. */
function RowAction({ label, hint, disabled, onClick, children }: { label: string; hint: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button type="button" variant="ghost" size="icon" aria-label={label} disabled={disabled} onClick={onClick} />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

function Comments({ project }: { project: ProjectDTO }) {
  const [rows, setRows] = useState<ProjectCommentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api<ProjectCommentsResponse>('GET', `/projects/${project.id}/comments`)
      .then((d) => setRows(d.comments))
      .catch((err) => setError(errorText(err, 'Could not load comments')));
  }, [project.id]);

  const update = async (r: ProjectCommentRow, change: UpdateProjectCommentInput) => {
    setBusy(r.id);
    setError(null);
    try {
      const d = await api<ProjectCommentsResponse>('PATCH', `/projects/${project.id}/comments/${r.id}`, change);
      setRows(d.comments);
    } catch (err) {
      setError(errorText(err, 'Could not update the comment'));
    } finally {
      setBusy(null);
    }
  };

  if (rows === null) return error ? <ErrorText>{error}</ErrorText> : <TableSkeleton />;
  if (rows.length === 0) {
    return (
      <EmptyState icon={<MessageSquareIcon />} title="No comments yet">
        Comments left on the staging site show up here, across all pages.
      </EmptyState>
    );
  }

  const archivedCount = rows.filter((r) => r.archivedAt).length;
  const visible = rows.filter((r) => showArchived || !r.archivedAt);
  // Each row opens the staging page at the pin; the widget scrolls to it after boot.
  // An archived comment has no pin on the site, so its row opens nothing.
  const pinUrl = (r: ProjectCommentRow) => `${r.pageUrl}#${BRAND.slug}-${r.number}`;
  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorText>{error}</ErrorText>}
      {archivedCount > 0 && (
        <Label className="w-fit font-normal text-muted-foreground">
          <Checkbox checked={showArchived} onCheckedChange={(checked) => setShowArchived(checked === true)} />
          Show archived ({archivedCount})
        </Label>
      )}
      {visible.length === 0 ? (
        <EmptyState icon={<ArchiveIcon />} title="All comments are archived." />
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12 pl-4">#</TableHead>
                <TableHead className="min-w-64">Comment</TableHead>
                <TableHead>Author</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Environment</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((r) => (
                <TableRow
                  key={r.id}
                  className={r.archivedAt ? 'align-top text-muted-foreground' : 'cursor-pointer align-top'}
                  onClick={r.archivedAt ? undefined : () => window.open(pinUrl(r), '_blank', 'noopener')}
                >
                  <TableCell className="pl-4 tabular-nums">
                    {r.archivedAt ? (
                      r.number
                    ) : (
                      <a
                        href={pinUrl(r)}
                        target="_blank"
                        rel="noopener"
                        className="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                        title="Open on the staging page"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {r.number}
                      </a>
                    )}
                  </TableCell>
                  <TableCell className="max-w-96 whitespace-normal">
                    {r.body && <p className="line-clamp-2 break-words" title={r.body}>{r.body}</p>}
                    <p className="mt-0.5 flex items-center gap-1 font-mono text-xs text-muted-foreground">
                      <span className="truncate">{r.pagePath}</span>
                      {!r.archivedAt && <ExternalLinkIcon className="size-3 flex-none" aria-hidden="true" />}
                      {r.replies > 0 && (
                        <span className="flex-none font-sans">
                          · {r.replies} {r.replies === 1 ? 'reply' : 'replies'}
                        </span>
                      )}
                    </p>
                  </TableCell>
                  <TableCell>{r.authorName}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-1">
                      {r.status === 'open' ? <Badge>Open</Badge> : <Badge variant="secondary">Resolved</Badge>}
                      {r.archivedAt && <Badge variant="outline">Archived</Badge>}
                    </span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {r.browser || r.device || r.os || r.viewport ? (
                      <>
                        <p className="text-foreground">{r.browser ?? 'Unknown browser'}</p>
                        <p>{[r.device, r.os].filter(Boolean).join(', ')}</p>
                        {r.viewport && (
                          <p className="tabular-nums">
                            {r.viewport.w} × {r.viewport.h}
                          </p>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground" title={formatDateTime(r.createdAt)}>
                    <p className="text-foreground">{formatRelative(r.createdAt)}</p>
                    <p className="text-xs tabular-nums">
                      {formatDay(r.createdAt)}, {formatTime(r.createdAt)}
                    </p>
                  </TableCell>
                  <TableCell className="pr-4" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end gap-1">
                      <RowAction
                        label={`${r.status === 'open' ? 'Resolve' : 'Reopen'} comment ${r.number}`}
                        hint={r.status === 'open' ? 'Resolve' : 'Reopen'}
                        disabled={busy === r.id}
                        onClick={() => update(r, { status: r.status === 'open' ? 'resolved' : 'open' })}
                      >
                        {r.status === 'open' ? <CircleCheckIcon /> : <RotateCcwIcon />}
                      </RowAction>
                      <RowAction
                        label={`${r.archivedAt ? 'Restore' : 'Archive'} comment ${r.number}`}
                        hint={r.archivedAt ? 'Restore' : 'Archive'}
                        disabled={busy === r.id}
                        onClick={() => update(r, { archived: !r.archivedAt })}
                      >
                        {r.archivedAt ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
                      </RowAction>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
