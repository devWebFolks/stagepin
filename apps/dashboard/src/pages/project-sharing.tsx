import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CircleCheckIcon, LinkIcon, PlusIcon, UsersIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  SHARE_LINK_LABEL,
  type CreateReviewLinkResponse,
  type ProjectDTO,
  type ReviewLinkDTO,
  type ReviewLinkGuestDTO,
  type ReviewLinksResponse,
} from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { CopyButton } from '@/components/copy-button';
import { ErrorText, TableSkeleton } from '@/components/page';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDateTime, formatDay } from '@/lib/format';

/** Label of the link made for a project when its Sharing tab is first opened. */
const MAIN_LABEL = 'Project link';

function errorText(err: unknown, fallback: string): string {
  return err instanceof RequestError ? err.message.replace(/^[\w.]+: /, '') : fallback;
}

/**
 * The link to send: the oldest link that still works, leaving out the one the widget makes
 * for "Copy link" on a comment. Extra links exist only to take access away from one group.
 */
function mainLink(links: ReviewLinkDTO[]): ReviewLinkDTO | undefined {
  return links
    .filter((l) => !l.revokedAt && l.url && l.label !== SHARE_LINK_LABEL)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
}

/**
 * People who commented through a link, once each, with how many comments they wrote. A
 * guest is made every time the link opens in a new browser, so names repeat and most
 * guests never write anything; those are left out.
 */
function commenters(guests: ReviewLinkGuestDTO[]): { name: string; count: number | null }[] {
  const byName = new Map<string, number | null>();
  for (const g of guests) {
    if (!g.displayName) continue;
    if (g.comments === undefined) {
      byName.set(g.displayName, null);
    } else if (g.comments > 0) {
      byName.set(g.displayName, (byName.get(g.displayName) ?? 0) + g.comments);
    }
  }
  return [...byName].map(([name, count]) => ({ name, count }));
}

function People({ guests }: { guests: ReviewLinkGuestDTO[] }) {
  const people = commenters(guests);
  if (people.length === 0) return <span className="text-muted-foreground">No comments yet</span>;
  return <>{people.map((p) => (p.count === null ? p.name : `${p.name} (${p.count})`)).join(', ')}</>;
}

export function Sharing({ project }: { project: ProjectDTO }) {
  const [links, setLinks] = useState<ReviewLinkDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [targetUrl, setTargetUrl] = useState(project.allowedHosts[0] ? `https://${project.allowedHosts[0]}/` : '');
  const [created, setCreated] = useState<CreateReviewLinkResponse | null>(null);
  const [toRevoke, setToRevoke] = useState<ReviewLinkDTO | null>(null);
  // The main link is made once, even when React runs the effect twice in development.
  const making = useRef(false);

  useEffect(() => {
    api<ReviewLinksResponse>('GET', `/projects/${project.id}/review-links`)
      .then(async (d) => {
        const host = project.allowedHosts[0];
        if (mainLink(d.links) || !host || making.current) return setLinks(d.links);
        making.current = true;
        const res = await api<CreateReviewLinkResponse>('POST', `/projects/${project.id}/review-links`, {
          label: MAIN_LABEL,
          targetUrl: `https://${host}/`,
        });
        setLinks([res.link, ...d.links]);
      })
      .catch((err) => setError(errorText(err, 'Could not load the links')));
  }, [project.id]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<CreateReviewLinkResponse>('POST', `/projects/${project.id}/review-links`, { label, targetUrl });
      setCreated(res);
      setLinks((prev) => [res.link, ...(prev ?? [])]);
      setLabel('');
      setAdding(false);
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
      // There is always a link to share: revoking the main one makes a fresh one.
      const host = project.allowedHosts[0];
      if (!mainLink(res.links) && host) {
        const fresh = await api<CreateReviewLinkResponse>('POST', `/projects/${project.id}/review-links`, {
          label: MAIN_LABEL,
          targetUrl: `https://${host}/`,
        });
        setLinks([fresh.link, ...res.links]);
      }
    } catch (err) {
      setError(errorText(err, 'Could not revoke the link'));
    }
  };

  const main = links ? mainLink(links) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Share with your client</h2>
          </CardTitle>
          <CardDescription>
            Anyone with this link sees the staging site and can comment after entering their name. No account needed. They always
            see the current version.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {links === null ? (
            !error && <div className="h-9 animate-pulse rounded-lg bg-muted" />
          ) : main?.url ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  readOnly
                  aria-label="Link to share"
                  data-testid="main-link"
                  value={main.url}
                  className="min-w-64 flex-1 font-mono text-xs"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <CopyButton text={main.url} label="Copy link" />
              </div>
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <UsersIcon className="size-4" aria-hidden="true" />
                <People guests={main.guests} />
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Add a staging host on the Setup tab first, then the link appears here.</p>
          )}
          {error && <ErrorText>{error}</ErrorText>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>All links</h2>
          </CardTitle>
          <CardDescription>
            One link is usually enough. Make another for a separate person or team, so you can revoke their access alone.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {adding ? (
            <form onSubmit={create} className="flex flex-wrap items-end gap-2">
              <div className="flex min-w-52 flex-1 flex-col gap-2">
                <Label htmlFor="link-label">Label</Label>
                <Input
                  id="link-label"
                  required
                  maxLength={120}
                  placeholder="e.g. Client marketing team"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="flex min-w-52 flex-1 flex-col gap-2">
                <Label htmlFor="link-target">Opens on page</Label>
                <Input id="link-target" type="url" required value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} />
              </div>
              <Button type="submit">
                <LinkIcon data-icon="inline-start" />
                Create link
              </Button>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </form>
          ) : (
            <Button type="button" variant="outline" className="w-fit" onClick={() => setAdding(true)}>
              <PlusIcon data-icon="inline-start" />
              Create another link
            </Button>
          )}

          {created && (
            <Alert role="status">
              <CircleCheckIcon className="text-emerald-600" />
              <AlertTitle>
                Link for <strong>{created.link.label}</strong> is ready
              </AlertTitle>
              <AlertDescription className="flex flex-col gap-2">
                <code data-testid="review-url" className="block rounded-md border bg-muted/50 p-2 font-mono text-xs break-all text-foreground">
                  {created.url}
                </code>
                <span>
                  <CopyButton text={created.url} label="Copy link" />
                </span>
              </AlertDescription>
            </Alert>
          )}

          {links === null ? (
            !error && <TableSkeleton />
          ) : (
            links.length > 0 && (
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-4">Label</TableHead>
                      <TableHead>Commented</TableHead>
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
                        <TableCell className="pl-4 font-medium">
                          {l.label}
                          {l.id === main?.id && (
                            <Badge variant="secondary" className="ml-2">
                              Main
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="max-w-64 whitespace-normal">
                          <People guests={l.guests} />
                        </TableCell>
                        <TableCell>{l.revokedAt ? <Badge variant="secondary">Revoked</Badge> : <Badge variant="outline">Active</Badge>}</TableCell>
                        <TableCell className="text-muted-foreground" title={formatDateTime(l.createdAt)}>
                          {formatDay(l.createdAt)}
                        </TableCell>
                        <TableCell className="pr-4">
                          <div className="flex items-center justify-end gap-1">
                            {l.url && !l.revokedAt && <CopyButton text={l.url} label="Copy link" />}
                            {!l.revokedAt && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:text-destructive"
                                onClick={() => setToRevoke(l)}
                              >
                                Revoke
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )
          )}
        </CardContent>
      </Card>

      <AlertDialog open={toRevoke !== null} onOpenChange={(open) => !open && setToRevoke(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke "{toRevoke?.label}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Everyone who opened it loses access. Their comments stay.
              {toRevoke?.id === main?.id && ' A new link to share is made right away.'}
            </AlertDialogDescription>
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
