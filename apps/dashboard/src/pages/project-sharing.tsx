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
import { api } from '../api';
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
import { Input } from '@/components/ui/input';
import { PopoverDescription, PopoverHeader, PopoverTitle } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';

/** Label of the link made for a project when its Share popover is first opened. */
const MAIN_LABEL = 'Project link';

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
 * guest is made every time the link opens in a new browser; guests who gave the same email are
 * one client, older ones without an email are told apart by name. Guests who never wrote
 * anything are left out.
 */
function commenters(guests: ReviewLinkGuestDTO[]): { name: string; email: string | null; count: number | null }[] {
  const people = new Map<string, { name: string; email: string | null; count: number | null }>();
  for (const g of guests) {
    if (!g.displayName) continue;
    const key = g.clientId ? `client:${g.clientId}` : `name:${g.displayName}`;
    const person = people.get(key) ?? { name: g.displayName, email: g.email ?? null, count: 0 };
    if (g.comments === undefined) person.count = null;
    else if (person.count !== null) person.count += g.comments;
    if (person.count === null || person.count > 0) people.set(key, person);
  }
  return [...people.values()];
}

function People({ guests }: { guests: ReviewLinkGuestDTO[] }) {
  const people = commenters(guests);
  if (people.length === 0) return <span className="text-muted-foreground">No comments yet</span>;
  return (
    <>
      {people.map((p, i) => (
        <span key={`${p.email ?? ''}:${p.name}`} title={p.email ?? undefined}>
          {i > 0 && ', '}
          {p.count === null ? p.name : `${p.name} (${p.count})`}
        </span>
      ))}
    </>
  );
}

/** What the Share popover holds: the client link, its reset, and who has commented through it. */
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
    <>
      <PopoverHeader>
        <PopoverTitle>Share with your client</PopoverTitle>
        <PopoverDescription>
          Anyone with this link can comment on the staging site after entering their name and email. No account or password needed. They always see the
          current round.
        </PopoverDescription>
      </PopoverHeader>
      {links === null ? (
        !error && <Skeleton className="h-8 w-full" />
      ) : main?.url ? (
        <>
          <Input
            readOnly
            aria-label="Link to share"
            data-testid="main-link"
            value={main.url}
            className="font-mono text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CopyButton text={main.url} label="Copy link" variant="default" />
            <Button type="button" variant="ghost" size="sm" disabled={resetting} onClick={() => setConfirmReset(true)}>
              <RotateCcwIcon data-icon="inline-start" />
              Reset link
            </Button>
          </div>
          <p className="flex items-start gap-1.5 border-t pt-3 text-muted-foreground">
            <UsersIcon className="mt-0.5 size-4 flex-none" aria-hidden="true" />
            <span className="max-h-24 overflow-y-auto">
              <People guests={links.flatMap((l) => l.guests)} />
            </span>
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">Add a staging host in Settings first, then the link appears here.</p>
      )}
      {error && <ErrorText>{error}</ErrorText>}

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
    </>
  );
}
