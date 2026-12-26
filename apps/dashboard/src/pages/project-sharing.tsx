import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDownIcon, GlobeIcon, LinkIcon, Loader2Icon, PlusIcon } from 'lucide-react';
import { toast } from 'sonner';
import { splitEmails } from '@stagepin/shared/emails';
import { RETURN_GAP_MS } from '@stagepin/shared/live';
import { canManage, ROLE_NAMES, type ProjectRole } from '@stagepin/shared/roles';
import type { CreateInviteResponse, ProjectDTO, ProjectMemberDTO, ProjectResponse, ProjectTeamResponse } from '@stagepin/shared/schemas';
import { api, load } from '../api';
import { navigate } from '../router';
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
import { Button } from '@/components/ui/button';
import { DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { copyText, offerToCopy } from '@/lib/copy';
import { errorText } from '@/lib/errors';
import { isInstalled, siteUrl } from '@/lib/install';
import { useKept } from '@/lib/kept';
import { useSites } from '@/lib/sites';

type TeamAccessData = {
  team: ProjectTeamResponse | null;
  teamError: string | null;
  setTeam: (team: ProjectTeamResponse) => void;
};

/**
 * The team of an open site, for the faces in the header and the Share dialog behind them. Opening the
 * dialog later checks again behind the list it already shows.
 */
export function useTeam(project: ProjectDTO | null, open: boolean): TeamAccessData {
  const id = project && !project.archivedAt && isInstalled(project) ? project.id : null;
  const path = `/projects/${id}/team`;
  const [team, setTeam] = useKept<ProjectTeamResponse>(path);
  const [teamError, setTeamError] = useState<string | null>(null);
  // One request at a time, also when React runs the effects twice in development.
  const asking = useRef(false);
  const askedAt = useRef(0);

  useEffect(() => {
    if (!id || (team && !open) || asking.current) return;
    if (team && Date.now() - askedAt.current < RETURN_GAP_MS) return;
    asking.current = true;
    askedAt.current = Date.now();
    load<ProjectTeamResponse>(path)
      .then((next) => {
        setTeam(next);
        setTeamError(null);
      })
      .catch((err) => setTeamError(errorText(err, 'Could not load the team')))
      .finally(() => (asking.current = false));
  }, [id, open]);

  return { team, teamError, setTeam };
}

/** One line of "Who has access": who, and on the right what they are, with a menu when something can be done. */
function AccessRow({
  avatar,
  name,
  hint,
  title,
  role,
  children,
}: {
  avatar: ReactNode;
  name: string;
  hint?: string;
  title?: string;
  role: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex h-11 items-center gap-3">
      {avatar}
      <span className="min-w-0 flex-1 truncate" title={title}>
        {name}
        {hint && <span className="text-muted-foreground"> {hint}</span>}
      </span>
      {children ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button type="button" variant="ghost" size="sm" className="-mr-2.5 font-normal" aria-label={`${name}: ${role}`} />}
          >
            {role}
            <ChevronDownIcon data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-36">
            {children}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span className="text-muted-foreground">{role}</span>
      )}
    </li>
  );
}

/** What an invited person can be given, with what each one lets them do. */
const LEVELS: { role: Exclude<ProjectRole, 'owner'>; hint: string }[] = [
  { role: 'member', hint: 'Comments and invites' },
  { role: 'full', hint: 'Also settings, Slack and people' },
];

/** What is asked before something that cannot be taken back. */
type Question = { title: string; text: string; action: string; run: () => Promise<void> };

const removing = (member: ProjectMemberDTO, run: Question['run']): Question => ({
  title: `Remove ${member.name}?`,
  text: 'They lose access to this site in the dashboard and the widget. Their comments stay.',
  action: 'Remove',
  run,
});

const leaving = (project: ProjectDTO, run: Question['run']): Question => ({
  title: `Leave ${project.name}?`,
  text: 'The site disappears from your list. You need a new invite to come back.',
  action: 'Leave site',
  run,
});

/** The Share dialog: one field to invite, one list of who has access, one link. */
export function Sharing({
  project,
  access: { team, teamError, setTeam },
  onChange,
}: {
  project: ProjectDTO;
  access: TeamAccessData;
  onChange: (project: ProjectDTO) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Question | null>(null);
  const { reload } = useSites();
  const input = useRef<HTMLInputElement>(null);
  const manages = canManage(project.role);
  const emails = splitEmails(text);

  const invite = async (list: string[]) => {
    if (busy || list.length === 0) return;
    setBusy(true);
    setError(null);
    const typed = list === emails;
    const sent: string[] = [];
    const unsent: string[] = [];
    try {
      for (const email of list) {
        const res = await api<CreateInviteResponse>('POST', `/projects/${project.id}/invites`, { email });
        setTeam(res.team);
        (res.emailed ? sent : unsent).push(email);
      }
    } catch (err) {
      setError(errorText(err, 'Could not send the invite'));
      input.current?.focus();
    }
    // What did not go through stays in the field.
    if (typed) setText(list.slice(sent.length + unsent.length).join(', '));
    if (sent.length > 0) toast.success(sent.length === 1 ? `Invite sent to ${sent[0]}` : `${sent.length} invites sent`);
    if (unsent.length > 0) {
      setError(`The email to ${unsent.join(', ')} did not go out. Choose “Copy invite” in the list and send it yourself.`);
    }
    setBusy(false);
  };

  const cancel = async (id: string) => {
    setError(null);
    try {
      setTeam(await api<ProjectTeamResponse>('DELETE', `/projects/${project.id}/invites/${id}`));
      toast.success('Invite canceled');
    } catch (err) {
      setError(errorText(err, 'Could not cancel the invite'));
    }
  };

  const copyInvite = async (url: string) => {
    if (await copyText(url)) toast.success('Invite copied');
    else offerToCopy(url);
  };

  const remove = async (member: ProjectMemberDTO) => {
    setError(null);
    try {
      const path = `/projects/${project.id}/members/${member.userId}`;
      if (member.me) {
        await api('DELETE', path);
        toast.success(`You left ${project.name}`);
        await reload(); // the list still has the site
        navigate('/projects');
        return;
      }
      setTeam(await api<ProjectTeamResponse>('DELETE', path));
      toast.success(`${member.name} was removed`);
    } catch (err) {
      setError(errorText(err, 'Could not remove that person'));
    }
  };

  const changeRole = async (member: ProjectMemberDTO, role: ProjectRole) => {
    if (role === member.role) return;
    setError(null);
    try {
      setTeam(await api<ProjectTeamResponse>('PATCH', `/projects/${project.id}/members/${member.userId}`, { role }));
      toast.success(role === 'full' ? `${member.name} has full access now` : `${member.name} is a member now`);
    } catch (err) {
      setError(errorText(err, 'Could not change the access'));
    }
  };

  const replaceLink = async () => {
    setError(null);
    try {
      onChange((await api<ProjectResponse>('POST', `/projects/${project.id}/link/replace`)).project);
      toast.success('The link was replaced. Copy the new one.');
    } catch (err) {
      setError(errorText(err, 'Could not replace the link'));
    }
  };

  return (
    <>
      <DialogHeader className="-mx-5 -mt-5 flex-row items-center justify-between border-b py-2.5 pr-12 pl-5">
        <DialogTitle className="truncate">Share this site</DialogTitle>
        {project.allowedHosts.length > 0 && (
          <CopyButton text={siteUrl(project)} label="Copy link" variant="ghost" icon={<LinkIcon data-icon="inline-start" />} className="text-primary hover:text-primary" />
        )}
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void invite(emails);
          }}
        >
          <Input
            ref={input}
            aria-label="Emails to invite"
            inputMode="email"
            autoComplete="off"
            placeholder="Add emails to invite"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" disabled={busy || emails.length === 0}>
            {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
            Invite
          </Button>
        </form>
        {team && (team.suggestions?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="People from your other sites">
            {team.suggestions!.map((s) => (
              <Button key={s.email} type="button" variant="outline" size="sm" title={s.email} className="font-normal" onClick={() => invite([s.email])}>
                <PlusIcon data-icon="inline-start" />
                {s.name}
              </Button>
            ))}
          </div>
        )}
        {(error ?? (team ? null : teamError)) && <ErrorText>{error ?? teamError}</ErrorText>}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-muted-foreground">Who has access</h3>
        {team ? (
          <ul className="-mx-5 flex max-h-72 flex-col overflow-x-hidden overflow-y-auto px-5" aria-label="Who has access">
            <AccessRow
              avatar={
                <span className="flex size-7 flex-none items-center justify-center">
                  <GlobeIcon className="size-5" aria-hidden="true" />
                </span>
              }
              name="Anyone with the link"
              role="can comment"
            >
              {manages ? (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() =>
                    setAsking({
                      title: 'Replace the link?',
                      text: 'The old link stops working for everyone who has it. Comments stay, and your team is not affected.',
                      action: 'Replace link',
                      run: replaceLink,
                    })
                  }
                >
                  Replace link
                </DropdownMenuItem>
              ) : null}
            </AccessRow>
            {team.members.map((m) => (
              <AccessRow
                key={m.userId}
                avatar={<PersonAvatar name={m.name} src={m.avatarUrl} />}
                name={m.name}
                hint={m.me ? '(you)' : undefined}
                title={m.email}
                role={ROLE_NAMES[m.role]}
              >
                {m.role !== 'owner' && (manages || m.me) ? (
                  <>
                    {!m.me && (
                      <>
                        <DropdownMenuRadioGroup value={m.role} onValueChange={(role: ProjectRole) => changeRole(m, role)}>
                          {LEVELS.map((level) => (
                            <DropdownMenuRadioItem key={level.role} value={level.role} closeOnClick>
                              <span className="flex flex-col">
                                {ROLE_NAMES[level.role]}
                                <span className="text-xs text-muted-foreground">{level.hint}</span>
                              </span>
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                        <DropdownMenuSeparator />
                      </>
                    )}
                    <DropdownMenuItem variant="destructive" onClick={() => setAsking(m.me ? leaving(project, () => remove(m)) : removing(m, () => remove(m)))}>
                      {m.me ? 'Leave site' : 'Remove'}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </AccessRow>
            ))}
            {team.invites.map((i) => (
                <AccessRow key={i.id} avatar={<PersonAvatar name={i.email} className="opacity-50" />} name={i.email} role="invited">
                  <DropdownMenuItem onClick={() => invite([i.email])}>Send again</DropdownMenuItem>
                  {i.url && <DropdownMenuItem onClick={() => copyInvite(i.url ?? '')}>Copy invite</DropdownMenuItem>}
                  <DropdownMenuItem variant="destructive" onClick={() => cancel(i.id)}>
                    Cancel invite
                  </DropdownMenuItem>
                </AccessRow>
            ))}
          </ul>
        ) : (
          !teamError && <Skeleton className="h-9 w-full" />
        )}
      </div>
      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking?.title}</AlertDialogTitle>
            <AlertDialogDescription>{asking?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                void asking?.run();
                setAsking(null);
              }}
            >
              {asking?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
