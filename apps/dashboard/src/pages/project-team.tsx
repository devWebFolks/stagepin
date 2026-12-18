import { useEffect, useState } from 'react';
import { LinkIcon, LogOutIcon, UserPlusIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { CreateInviteResponse, ProjectDTO, ProjectMemberDTO, ProjectTeamResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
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
import { errorText } from '@/lib/errors';
import { useLive } from '@/lib/live';
import { formatDay, formatRelative } from '@/lib/format';

/**
 * The Team tab: who works on the project and, for the owner, one-time invite links.
 * Links are copied and sent by hand; invites by email are in the Share dialog.
 */
export function Team({ project }: { project: ProjectDTO }) {
  const [team, setTeam] = useState<ProjectTeamResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const owner = project.role === 'owner';

  useEffect(() => {
    api<ProjectTeamResponse>('GET', `/projects/${project.id}/team`)
      .then(setTeam)
      .catch((err) => setError(errorText(err, 'Could not load the team')));
  }, [project.id]);
  useLive(async () => {
    const next = await api<ProjectTeamResponse>('GET', `/projects/${project.id}/team`);
    return () => {
      setError(null);
      setTeam(next);
    };
  });

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!team) return <TableSkeleton rows={3} />;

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
      if (res.invite.url) await navigator.clipboard.writeText(res.invite.url).catch(() => {});
      toast.success('Invite link copied');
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
          <h2>Invite a developer</h2>
        </CardTitle>
        <CardDescription>
          Create a link and send it to one person. It works once, for 7 days, and opens this project only. They sign in
          with Google.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Button className="w-fit" disabled={busy} onClick={create}>
          <UserPlusIcon data-icon="inline-start" />
          Create invite link
        </Button>
        {team.invites.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Invite links not used yet">
            {team.invites.map((invite) => (
              <li key={invite.id} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center">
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
          <h2>People on this project</h2>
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
                  {m.email} · {m.role === 'owner' ? 'created the project' : 'joined'} {formatDay(m.joinedAt)}
                </span>
              </div>
              <Badge variant={m.role === 'owner' ? 'default' : 'secondary'}>{m.role === 'owner' ? 'Owner' : 'Member'}</Badge>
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
          <p className="text-sm text-muted-foreground">Only you so far. Invite a developer by email from Share, or create a link above.</p>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </CardContent>
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removing?.me ? `Leave ${project.name}?` : `Remove ${removing?.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.me
                ? 'The project disappears from your list. You need a new invite link to come back.'
                : 'They lose access to this project in the dashboard and the widget. Their comments stay.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => removing && remove(removing)}>
              {removing?.me ? 'Leave project' : 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
