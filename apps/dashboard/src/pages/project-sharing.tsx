import { useEffect, useRef, useState } from 'react';
import { RotateCcwIcon, UsersIcon } from 'lucide-react';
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
import { ErrorText } from '@/components/page';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

/** Label of the link made for a project when its Sharing tab is first opened. */
const MAIN_LABEL = 'Project link';

function errorText(err: unknown, fallback: string): string {
  return err instanceof RequestError ? err.message.replace(/^[\w.]+: /, '') : fallback;
}

/**
 * The link to send: the oldest link that still works, leaving out the one the widget makes
 * for "Copy link" on a comment. A project has one; older projects may still hold extras,
 * which keep working until the link is reset.
 */
function mainLink(links: ReviewLinkDTO[]): ReviewLinkDTO | undefined {
  return links
    .filter((l) => !l.revokedAt && l.url && l.label !== SHARE_LINK_LABEL)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
}

/**
 * People who commented through any of the project's links, once each, with how many comments they wrote. A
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
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  // The main link is made once, even when React runs the effect twice in development.
  const making = useRef(false);
  const host = project.allowedHosts[0];

  const makeMain = () =>
    api<CreateReviewLinkResponse>('POST', `/projects/${project.id}/review-links`, {
      label: MAIN_LABEL,
      targetUrl: `https://${host}/`,
    });

  useEffect(() => {
    api<ReviewLinksResponse>('GET', `/projects/${project.id}/review-links`)
      .then(async (d) => {
        if (mainLink(d.links) || !host || making.current) return setLinks(d.links);
        making.current = true;
        const res = await makeMain();
        setLinks([res.link, ...d.links]);
      })
      .catch((err) => setError(errorText(err, 'Could not load the link')));
  }, [project.id]);

  /** Turns off every link that still works, the widget's own included, and makes a new one. */
  const reset = async () => {
    setConfirmReset(false);
    setError(null);
    setResetting(true);
    try {
      let current = links ?? [];
      for (const l of current.filter((x) => !x.revokedAt)) {
        current = (await api<ReviewLinksResponse>('PATCH', `/projects/${project.id}/review-links/${l.id}`, { revoked: true })).links;
      }
      const res = await makeMain();
      setLinks([res.link, ...current]);
      toast.success('New link ready. The old one no longer works.');
    } catch (err) {
      setError(errorText(err, 'Could not reset the link'));
    } finally {
      setResetting(false);
    }
  };

  const main = links ? mainLink(links) : undefined;

  return (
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
              <Button type="button" variant="ghost" disabled={resetting} onClick={() => setConfirmReset(true)}>
                <RotateCcwIcon data-icon="inline-start" />
                Reset link
              </Button>
            </div>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <UsersIcon className="size-4" aria-hidden="true" />
              <People guests={links.flatMap((l) => l.guests)} />
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Add a staging host on the Setup tab first, then the link appears here.</p>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </CardContent>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset the link?</AlertDialogTitle>
            <AlertDialogDescription>
              The current link stops working and everyone who opened it loses access. Their comments stay. You get a new link to
              send to the people who should keep commenting.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={reset}>
              Reset link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
