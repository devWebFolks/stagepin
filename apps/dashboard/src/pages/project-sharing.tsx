import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2Icon, RotateCcwIcon, UsersIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  SHARE_LINK_LABEL,
  type CreateInviteResponse,
  type CreateReviewLinkResponse,
  type ProjectDTO,
  type ProjectTeamResponse,
  type ReviewLinkDTO,
  type ReviewLinkGuestDTO,
  type ReviewLinksResponse,
} from '@stagepin/shared/schemas';
import { api } from '../api';
import { CopyButton } from '@/components/copy-button';
import { ErrorText } from '@/components/page';
import { PersonAvatar } from '@/components/person-avatar';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';

/** Label of the link made for a project when its Share dialog is first opened. */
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

/** Invites by email, the people on the project, and the invites still open. */
function TeamAccess({ project }: { project: ProjectDTO }) {
  const [team, setTeam] = useState<ProjectTeamResponse | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The last invite whose mail did not go out: its link has to be sent by hand. */
  const [unsent, setUnsent] = useState<{ email: string; url: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<ProjectTeamResponse>('GET', `/projects/${project.id}/team`)
      .then(setTeam)
      .catch((err) => setError(errorText(err, 'Could not load the team')));
  }, [project.id]);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim();
    if (busy || !to) return;
    setBusy(true);
    setError(null);
    setUnsent(null);
    try {
      const res = await api<CreateInviteResponse>('POST', `/projects/${project.id}/invites`, { email: to });
      setTeam(res.team);
      setEmail('');
      if (res.emailed) toast.success(`Invite sent to ${to}`);
      else if (res.invite.url) setUnsent({ email: to, url: res.invite.url });
    } catch (err) {
      setError(errorText(err, 'Could not send the invite'));
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setError(null);
    try {
      setTeam(await api<ProjectTeamResponse>('DELETE', `/projects/${project.id}/invites/${id}`));
      setUnsent(null);
      toast.success('Invite revoked');
    } catch (err) {
      setError(errorText(err, 'Could not revoke the invite'));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <form className="flex flex-col gap-2" onSubmit={invite}>
        <Label htmlFor="invite-email">Invite to the team</Label>
        <div className="flex gap-2">
          <Input
            ref={input}
            id="invite-email"
            type="email"
            required
            autoComplete="off"
            maxLength={320}
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" disabled={busy || !email.trim()}>
            {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
            Invite
          </Button>
        </div>
      </form>
      {error && <ErrorText>{error}</ErrorText>}
      {unsent && (
        <div className="flex flex-col gap-2 rounded-lg border p-3" role="status">
          <p>The email to {unsent.email} did not go out. Send them this link yourself, it works once.</p>
          <div className="flex gap-2">
            <Input readOnly aria-label="Invite link" value={unsent.url} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <CopyButton text={unsent.url} label="Copy invite" size="default" />
          </div>
        </div>
      )}
      {team ? (
        <ul className="flex max-h-56 flex-col gap-3 overflow-y-auto" aria-label="Team">
          {team.members.map((m) => (
            <li key={m.userId} className="flex items-center gap-3">
              <PersonAvatar name={m.name} src={m.avatarUrl} className="size-9" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="truncate">{m.name}</span>
                  {m.me && <Badge variant="secondary">You</Badge>}
                  {m.role === 'owner' && <Badge>Owner</Badge>}
                </span>
                <span className="truncate text-xs text-muted-foreground">{m.email}</span>
              </div>
            </li>
          ))}
          {team.invites
            .filter((i) => i.email)
            .map((i) => (
              <li key={i.id} className="flex items-center gap-3">
                <PersonAvatar name={i.email ?? ''} className="size-9" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="truncate">{i.email}</span>
                    <Badge variant="outline">Invited</Badge>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">Has not joined yet</span>
                </div>
                {i.url && <CopyButton text={i.url} variant="ghost" />}
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Revoke the invite to ${i.email}`} onClick={() => revoke(i.id)}>
                  <XIcon />
                </Button>
              </li>
            ))}
        </ul>
      ) : (
        !error && <Skeleton className="h-9 w-full" />
      )}
    </div>
  );
}

/** What the Share dialog holds: the team, the client link, its reset, and who has commented through it. */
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
      <DialogHeader>
        <DialogTitle className="truncate pr-8">Share “{project.name}”</DialogTitle>
      </DialogHeader>
      <TeamAccess project={project} />
      <div className="flex flex-col gap-1 border-t pt-4">
        <h3 className="font-medium">General access</h3>
        <DialogDescription>Anyone with the link can comment</DialogDescription>
      </div>
      {links === null ? (
        !error && <Skeleton className="h-8 w-full" />
      ) : main?.url ? (
        <>
          <div className="flex items-center gap-2">
            <Input
              readOnly
              aria-label="Link to share"
              data-testid="main-link"
              value={main.url}
              className="font-mono text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
            <CopyButton text={main.url} label="Copy link" size="default" />
          </div>
          <div className="flex items-start justify-between gap-2 border-t pt-3 text-muted-foreground">
            <p className="flex min-w-0 items-start gap-1.5 py-1">
              <UsersIcon className="mt-0.5 size-4 flex-none" aria-hidden="true" />
              <span className="max-h-24 overflow-y-auto">
                <People guests={links.flatMap((l) => l.guests)} />
              </span>
            </p>
            <Button type="button" variant="ghost" size="sm" disabled={resetting} onClick={() => setConfirmReset(true)}>
              <RotateCcwIcon data-icon="inline-start" />
              Reset link
            </Button>
          </div>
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
