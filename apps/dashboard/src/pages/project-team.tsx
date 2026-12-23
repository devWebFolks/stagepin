import { useEffect, useState } from 'react';
import { LinkIcon, LogOutIcon, UserPlusIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { CreateInviteResponse, ProjectDTO, ProjectMemberDTO, ProjectTeamResponse } from '@stagepin/shared/schemas';
import { api, load } from '../api';
import { navigate } from '../router';
import { CopyButton } from '@/components/copy-button';
import { ErrorText, TableSkeleton } from '@/components/page';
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { copyText } from '@/lib/copy';
import { errorText } from '@/lib/errors';
import { useKept } from '@/lib/kept';
import { useLive } from '@/lib/live';
import { useSites } from '@/lib/sites';
import { formatDay, formatRelative } from '@/lib/format';

/**
 * The Team section: who works on the site and, for the owner, one-time invite links.
 * Links are copied and sent by hand; invites by email are in the Share dialog.
 */
export function Team({ project }: { project: ProjectDTO }) {
  const path = `/projects/${project.id}/team`;
  const [team, setTeam] = useKept<ProjectTeamResponse>(path);
  const [error, setError] = useState<string | null>(null);
  const owner = project.role === 'owner';

  useEffect(() => {
    load<ProjectTeamResponse>(path)
      .then(setTeam)
      .catch((err) => setError(errorText(err, 'Could not load the team')));
  }, [path]);
  useLive(async () => {
    const next = await api<ProjectTeamResponse>('GET', path);
    return () => {
      setError(null);
      setTeam(next);
    };
  });

  if (!team) return error ? <ErrorText>{error}</ErrorText> : <TableSkeleton rows={3} />;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {owner && !project.archivedAt && <Invites project={project} team={team} onChange={setTeam} />}
      <Members project={project} team={team} onChange={setTeam} />
    </div>
  );
}

function Invites({
  project,
  team,
  onChange,
}: {
  project: ProjectDTO;
  team: ProjectTeamResponse;
  onChange: (t: ProjectTeamResponse) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<CreateInviteResponse>('POST', `/projects/${project.id}/invites`);
      onChange(res.team);
      const copied = res.invite.url !== null && (await copyText(res.invite.url));
      toast.success(copied ? 'Invite link copied' : 'Invite link created. Copy it from the list.');
    } catch (err) {
      setError(errorText(err, 'Could not create the invite link'));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setError(null);
    try {
      onChange(await api<ProjectTeamResponse>('DELETE', `/projects/${project.id}/invites/${id}`));
      toast.success('Invite link revoked');
    } catch (err) {
      setError(errorText(err, 'Could not revoke the link'));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Invite with a link</h2>
        </CardTitle>
        <CardDescription>
          For one person: the link works once, for 7 days, and opens this site only. They sign in with Google or an email
          code.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Button className="w-fit" disabled={busy} onClick={create}>
          <UserPlusIcon data-icon="inline-start" />
          Create invite link
        </Button>
        {team.invites.length > 0 && (
          <ul className="divide-y border-t" aria-label="Invite links not used yet">
            {team.invites.map((invite) => (
              <li key={invite.id} className="flex flex-col gap-2 py-4 last:pb-0 sm:flex-row sm:items-center sm:gap-3">
                <LinkIcon className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Input readOnly value={invite.url ?? ''} aria-label="Invite link" className="h-8 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                  <span className="text-xs text-muted-foreground">
                    {invite.email ? `Sent to ${invite.email} · ` : ''}Not used yet · expires {formatRelative(invite.expiresAt)}
                  </span>
                </div>
                <div className="flex gap-2">
                  {invite.url && <CopyButton text={invite.url} />}
                  <Button variant="ghost" size="sm" onClick={() => revoke(invite.id)}>
                    <XIcon data-icon="inline-start" />
                    Revoke
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </CardContent>
    </Card>
  );
}

function Members({
  project,
  team,
  onChange,
}: {
  project: ProjectDTO;
  team: ProjectTeamResponse;
  onChange: (t: ProjectTeamResponse) => void;
}) {
  const { reload } = useSites();
  const [removing, setRemoving] = useState<ProjectMemberDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const owner = project.role === 'owner';

  const remove = async (member: ProjectMemberDTO) => {
    setRemoving(null);
    setError(null);
    try {
      if (member.me) {
        await api('DELETE', `/projects/${project.id}/members/${member.userId}`);
        toast.success(`You left ${project.name}`);
        await reload(); // the list still has the site
        navigate('/projects');
        return;
      }
      onChange(await api<ProjectTeamResponse>('DELETE', `/projects/${project.id}/members/${member.userId}`));
      toast.success(`${member.name} was removed`);
    } catch (err) {
      setError(errorText(err, 'Could not remove that person'));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>People on this site</h2>
        </CardTitle>
        <CardDescription>
          Everyone here can comment and resolve. Only the owner changes settings and the team.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="flex flex-col divide-y">
          {team.members.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <PersonAvatar name={m.name} src={m.avatarUrl} className="size-9" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2 truncate text-sm font-medium">
                  {m.name}
                  {m.me && <span className="font-normal text-muted-foreground">(you)</span>}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {m.email} · {m.role === 'owner' ? 'added the site' : 'joined'} {formatDay(m.joinedAt)}
                </span>
              </div>
              <Badge variant={m.role === 'owner' ? 'secondary' : 'outline'}>{m.role === 'owner' ? 'Owner' : 'Member'}</Badge>
              {m.role === 'member' && (owner || m.me) && (
                <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>
                  {m.me ? <LogOutIcon data-icon="inline-start" /> : <XIcon data-icon="inline-start" />}
                  {m.me ? 'Leave' : 'Remove'}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {owner && team.members.length === 1 && (
          <p className="text-sm text-muted-foreground">Only you so far. Invite people by email from Share, or create a link above.</p>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </CardContent>
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removing?.me ? `Leave ${project.name}?` : `Remove ${removing?.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.me
                ? 'The site disappears from your list. You need a new invite to come back.'
                : 'They lose access to this site in the dashboard and the widget. Their comments stay.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => removing && remove(removing)}>
              {removing?.me ? 'Leave site' : 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
