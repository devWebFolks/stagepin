import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CheckIcon, CircleCheckIcon, GlobeIcon, PlusIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import { watchLive } from '@stagepin/shared/live';
import {
  HostnameSchema,
  siteAddress,
  type InstallCheckResponse,
  type ProjectDTO,
  type ProjectResponse,
} from '@stagepin/shared/schemas';
import { api } from '../api';
import { AppLink } from '@/components/app-link';
import { sitePath } from '@/components/app-sidebar';
import { INSTALL_TEXT, InstallCheckStatus, SnippetField, useInstallCheck } from '@/components/install-code';
import { ErrorText } from '@/components/page';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorText } from '@/lib/errors';
import { formatDateTime, formatRelative } from '@/lib/format';
import { isInstalled } from '@/lib/install';
import { cn } from '@/lib/utils';

/** How often an open project page asks whether the widget has shown up on staging. */
const POLL_MS = 10_000;

type ProjectProps = { project: ProjectDTO; onChange: (p: ProjectDTO) => void };

/**
 * Watches for the widget until it is installed: looks for the snippet on the first staging
 * host now and when the person comes back to this tab, and polls for the widget's first
 * start, which also covers sites our server cannot open (a password, for example).
 */
export function useInstallWatch(project: ProjectDTO | null, onChange: (p: ProjectDTO) => void) {
  const id = project?.id;
  const host = project?.allowedHosts[0];
  const url = host && siteAddress(host, project?.origins);
  const waiting = project !== null && !project.archivedAt && !isInstalled(project) && url !== undefined;
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    if (!waiting || !id) return;
    let alive = true;
    const refresh = async () => {
      const { project: next } = await api<ProjectResponse>('GET', `/projects/${id}`);
      if (alive && isInstalled(next)) latest.current(next);
    };
    const look = async () => {
      const { installed } = await api<InstallCheckResponse>('POST', `/projects/${id}/install-check`, { url });
      if (alive && installed) await refresh();
    };
    const quietly = (job: () => Promise<void>) => void job().catch(() => undefined);
    const onFocus = () => quietly(look);
    quietly(look);
    const stop = watchLive(refresh, POLL_MS);
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      stop();
      window.removeEventListener('focus', onFocus);
    };
  }, [waiting, id, url]);
}

/** One line for the project header: whether the widget runs, and when it last did. */
export function InstallStatus({ project }: { project: ProjectDTO }) {
  if (project.archivedAt) return <span>Archived, the widget is off</span>;
  if (!isInstalled(project)) return <span>Not installed yet</span>;
  return (
    <span className="inline-flex items-center gap-1.5" title={project.widgetSeenAt ? formatDateTime(project.widgetSeenAt) : undefined}>
      <CircleCheckIcon className="size-4 text-success" aria-hidden="true" />
      {project.widgetSeenAt ? `Installed, last seen ${formatRelative(project.widgetSeenAt)}` : 'Installed'}
    </span>
  );
}

/** Where the widget works: the list, and a field for one more. The last address cannot go, only be replaced. */
export function HostsField({ project, onChange }: ProjectProps) {
  const [newHost, setNewHost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const hosts = project.allowedHosts;

  const save = async (next: string[]): Promise<boolean> => {
    setError(null);
    setSaving(true);
    try {
      onChange((await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { allowedHosts: next })).project);
      toast.success('Addresses saved');
      return true;
    } catch (err) {
      setError(errorText(err, 'Could not save the addresses'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const host = HostnameSchema.safeParse(newHost);
    if (!host.success) return setError(host.error.issues[0]?.message ?? 'That is not a site address');
    // Sent as typed: the API also keeps http:// and the port, which the list does not show.
    if (hosts.includes(host.data) || (await save([...hosts, newHost.trim()]))) setNewHost('');
  };

  return (
    <div className="flex flex-col gap-4">
      {hosts.length > 0 && (
        <ul data-testid="hosts" className="divide-y rounded-lg border">
          {hosts.map((h) => (
            <li key={h} className="flex min-h-11 items-center gap-3 py-1.5 pr-1.5 pl-3.5">
              <GlobeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 font-medium break-all">{h}</span>
              {hosts.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  aria-label={`Remove ${h}`}
                  disabled={saving}
                  onClick={() => save(hosts.filter((x) => x !== h))}
                >
                  <XIcon />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-col gap-2">
        <Label htmlFor="new-host">{hosts.length > 0 ? 'Add another address' : 'URL address'}</Label>
        <div className="flex gap-2">
          <Input
            id="new-host"
            className="h-9"
            value={newHost}
            placeholder="acme.webflow.io"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="new-host-hint"
            aria-invalid={error !== null}
            onChange={(e) => (setNewHost(e.target.value), setError(null))}
          />
          <Button type="submit" variant="outline" size="lg" className="h-9" disabled={saving || !newHost.trim()}>
            <PlusIcon data-icon="inline-start" />
            Add
          </Button>
        </div>
        {error && <ErrorText>{error}</ErrorText>}
        <p id="new-host-hint" className="text-sm text-muted-foreground">
          For one part of a site, add its path: user.github.io/site
        </p>
      </form>
    </div>
  );
}

/** The addresses as the first steps show them: nothing to fill in, and the way to where they change. */
function HostsSummary({ project }: { project: ProjectDTO }) {
  return (
    <ul data-testid="hosts" className="divide-y rounded-lg border">
      {project.allowedHosts.map((h, i) => (
        <li key={h} className="flex min-h-11 items-center gap-3 py-1.5 pr-1.5 pl-3.5">
          <GlobeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 font-medium break-all">{h}</span>
          {i === 0 && (
            <AppLink to={sitePath(project.id, 'install')} aria-label="Change URL address" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              Change
            </AppLink>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The code to paste, and whether it is on the site. */
export function InstallCode({ project, onChange }: ProjectProps) {
  const { check, run } = useInstallCheck(project, {
    onFound: () => {
      api<ProjectResponse>('GET', `/projects/${project.id}`)
        .then((d) => onChange(d.project))
        .catch(() => undefined); // the check has said what matters
    },
  });
  const checking = check.state === 'checking';
  return (
    <div className="flex flex-col gap-4">
      <SnippetField site={project} />
      {project.allowedHosts.length > 0 && (
        <InstallCheckStatus
          site={project}
          check={check}
          action={
            <Button type="button" variant={isInstalled(project) ? 'outline' : 'default'} disabled={checking} aria-busy={checking} onClick={run}>
              {isInstalled(project) ? 'Check again' : 'Check installation'}
            </Button>
          }
        />
      )}
    </div>
  );
}

type StepProps = { n: number; title: string; description: string; state: 'done' | 'current' | 'next'; children?: ReactNode };

/** The accent is on the step to do now; a done one steps back. */
function Step({ n, title, description, state, children }: StepProps) {
  return (
    <li aria-current={state === 'current' ? 'step' : undefined} className="flex gap-3 border-t pt-4 first:border-t-0 first:pt-0">
      <span
        className={cn(
          'flex size-6 flex-none items-center justify-center rounded-full text-xs font-medium tabular-nums',
          state === 'done' && 'bg-success/10 text-success',
          state === 'current' && 'bg-primary text-primary-foreground',
          state === 'next' && 'bg-muted text-muted-foreground',
        )}
      >
        {state === 'done' ? <CheckIcon className="size-3.5" aria-label="Done" /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <h3 className={cn('font-medium', state === 'next' && 'text-muted-foreground')}>{title}</h3>
          <p className="text-muted-foreground">{description}</p>
        </div>
        {children}
      </div>
    </li>
  );
}

/** What a new project shows in place of its comments until the widget runs on staging. */
export function FirstSteps({ project, onChange }: ProjectProps) {
  const hasAddress = project.allowedHosts.length > 0;
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>
          <h2>3 steps to the first comment</h2>
        </CardTitle>
        <CardDescription>Once the widget is on the site, its comments show up here.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col gap-4">
          <Step n={1} state={hasAddress ? 'done' : 'current'} title="Add the URL address" description="The widget works only on the addresses listed here.">
            {hasAddress ? <HostsSummary project={project} /> : <HostsField project={project} onChange={onChange} />}
          </Step>
          <Step n={2} state={hasAddress ? 'current' : 'next'} title="Paste the code" description={INSTALL_TEXT}>
            <InstallCode project={project} onChange={onChange} />
          </Step>
          <Step
            n={3}
            state="next"
            title="Share the link"
            description="The Share button appears here once the widget is installed. Reviewers need no account, only a name and an email."
          />
        </ol>
      </CardContent>
    </Card>
  );
}
