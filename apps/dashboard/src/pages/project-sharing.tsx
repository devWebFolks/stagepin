import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2Icon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { CreateInviteResponse, ProjectDTO, ProjectTeamResponse } from '@stagepin/shared/schemas';
import { api, writeCount } from '../api';
import { CopyButton } from '@/components/copy-button';
import { ErrorText } from '@/components/page';
import { PersonAvatar } from '@/components/person-avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';
import { siteUrl } from '@/lib/install';

type TeamAccessData = {
  team: ProjectTeamResponse | null;
  teamError: string | null;
  setTeam: (team: ProjectTeamResponse) => void;
};

/**
 * The team in the Share dialog, loaded with the project page so that the dialog opens ready.
 * Opening the dialog checks it again behind the list it already shows.
 */
export function useTeam(project: ProjectDTO | null, open: boolean): TeamAccessData {
  const [team, setTeam] = useState<ProjectTeamResponse | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);
  // One request at a time, also when React runs the effects twice in development.
  const asking = useRef(false);
  const id = project && !project.archivedAt ? project.id : null;

  useEffect(() => {
    if (!id || (team && !open) || asking.current) return;
    asking.current = true;
    const before = writeCount();
    api<ProjectTeamResponse>('GET', `/projects/${id}/team`)
      .then((next) => {
        // An answer that overlapped an invite made here may be older than it.
        setTeam((now) => (now && writeCount() !== before ? now : next));
        setTeamError(null);
      })
      .catch((err) => setTeamError(errorText(err, 'Could not load the team')))
      .finally(() => (asking.current = false));
  }, [id, open]);

  return { team, teamError, setTeam };
}

/** Invites by email, the people on the project, and the invites still open. */
function TeamAccess({ project, access: { team, teamError, setTeam } }: { project: ProjectDTO; access: TeamAccessData }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The last invite whose mail did not go out: its link has to be sent by hand. */
  const [unsent, setUnsent] = useState<{ email: string; url: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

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
      {(error ?? (team ? null : teamError)) && <ErrorText>{error ?? teamError}</ErrorText>}
      {unsent && (
        <div className="flex flex-col gap-2 rounded-lg border p-3" role="status">
          <p>The email to {unsent.email} did not go out. Send them this link yourself. It works once, for 7 days.</p>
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
                  {m.role === 'owner' && <Badge variant="secondary">Owner</Badge>}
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
        !teamError && <Skeleton className="h-9 w-full" />
      )}
    </div>
  );
}

/** What the Share dialog holds: the team and the project's link. */
export function Sharing({ project, access }: { project: ProjectDTO; access: TeamAccessData }) {
  const link = siteUrl(project);

  return (
    <>
      <DialogHeader>
        <DialogTitle className="truncate pr-8">Share “{project.name}”</DialogTitle>
      </DialogHeader>
      <TeamAccess project={project} access={access} />
      <div className="flex flex-col gap-1 border-t pt-4">
        <h3 className="font-medium">Link to the site</h3>
        <DialogDescription>Anyone with the link can see the comments and add their own. No account needed.</DialogDescription>
      </div>
      {project.allowedHosts.length === 0 ? (
        <p className="text-muted-foreground">Add an address in Installation first, then the link appears here.</p>
      ) : (
        <div className="flex items-center gap-2">
          <Input
            readOnly
            aria-label="Link to share"
            data-testid="main-link"
            value={link}
            className="font-mono text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
          <CopyButton text={link} label="Copy link" size="default" />
        </div>
      )}
    </>
  );
}
