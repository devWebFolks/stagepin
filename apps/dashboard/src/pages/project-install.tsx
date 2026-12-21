import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CheckIcon, CircleCheckIcon, CircleXIcon, Loader2Icon, PlusIcon, Share2Icon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  normalizeHost,
  type InstallCheckResponse,
  type ProjectDTO,
  type ProjectResponse,
} from '@stagepin/shared/schemas';
import { api, WIDGET_URL } from '../api';
import { CopyButton } from '@/components/copy-button';
import { ErrorText } from '@/components/page';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  const waiting = project !== null && !project.archivedAt && !isInstalled(project) && host !== undefined;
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
      const { installed } = await api<InstallCheckResponse>('POST', `/projects/${id}/install-check`, { url: `https://${host}/` });
      if (alive && installed) await refresh();
    };
    const quietly = (job: () => Promise<void>) => void job().catch(() => undefined);
    const onFocus = () => quietly(look);
    quietly(look);
    const timer = setInterval(() => {
      if (!document.hidden) quietly(refresh);
    }, POLL_MS);
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [waiting, id, host]);
}

/** One line for the project header: whether the widget runs, and when it last did. */
export function InstallStatus({ project }: { project: ProjectDTO }) {
  if (project.archivedAt) return <>Archived, the widget is off</>;
  if (!isInstalled(project)) return <>Not installed yet</>;
  return (
    <span className="inline-flex items-center gap-1.5" title={project.widgetSeenAt ? formatDateTime(project.widgetSeenAt) : undefined}>
      <CircleCheckIcon className="size-4" aria-hidden="true" />
      {project.widgetSeenAt ? `Installed, last seen ${formatRelative(project.widgetSeenAt)}` : 'Installed'}
    </span>
  );
}

export function HostsField({ project, onChange }: ProjectProps) {
  const [newHost, setNewHost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const hosts = project.allowedHosts;

  const save = async (next: string[]): Promise<boolean> => {
    setError(null);
    try {
      onChange((await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { allowedHosts: next })).project);
      toast.success('Staging addresses saved');
      return true;
    } catch (err) {
      setError(errorText(err, 'Could not save the addresses'));
      return false;
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const host = normalizeHost(newHost);
    if (!host) return;
    if (hosts.includes(host) || (await save([...hosts, host]))) setNewHost('');
  };

  return (
    <div className="flex flex-col gap-3">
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
        <div className="flex min-w-56 flex-1 flex-col gap-2">
          <Label htmlFor="new-host">Add a staging address</Label>
          <Input
            id="new-host"
            value={newHost}
            placeholder="acme.webflow.io"
            aria-describedby="new-host-hint"
            onChange={(e) => setNewHost(e.target.value)}
          />
        </div>
        <Button type="submit" variant="outline">
          <PlusIcon data-icon="inline-start" />
          Add
        </Button>
      </form>
      <p id="new-host-hint" className="text-sm text-muted-foreground">
        A domain covers all its pages. To cover only a part, add a path, such as{' '}
        <span className="font-mono">user.github.io/site</span>.
      </p>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

export function SnippetField({ project }: { project: ProjectDTO }) {
  const snippet = `<script defer src="${WIDGET_URL}" data-project="${project.publicKey}"></script>`;
  return (
    <div className="flex flex-col items-start gap-3">
      <pre
        data-testid="snippet"
        className="w-full overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap"
      >
        <code>{snippet}</code>
      </pre>
      <CopyButton text={snippet} label="Copy snippet" />
    </div>
  );
}

/** The manual fallback: any staging page, with the reason when the snippet is not there. */
export function InstallCheck({ project, onChange }: ProjectProps) {
  const host = project.allowedHosts[0];
  const [url, setUrl] = useState<string | null>(null);
  const [check, setCheck] = useState<InstallCheckResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const value = url ?? (host ? `https://${host}/` : '');

  const run = async (e: FormEvent) => {
    e.preventDefault();
    setCheck(null);
    setChecking(true);
    try {
      const result = await api<InstallCheckResponse>('POST', `/projects/${project.id}/install-check`, { url: value });
      setCheck(result);
      if (result.installed) onChange((await api<ProjectResponse>('GET', `/projects/${project.id}`)).project);
    } catch (err) {
      setCheck({ installed: false, reason: errorText(err, 'The check did not finish. Try again.') });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={run} className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-56 flex-1 flex-col gap-2">
          <Label htmlFor="check-url">Staging page URL</Label>
          <Input id="check-url" type="url" required value={value} onChange={(e) => setUrl(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" disabled={checking} aria-busy={checking}>
          {checking && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
          {checking ? 'Checking…' : 'Check'}
        </Button>
      </form>
      {check &&
        (check.installed ? (
          <Alert>
            <CircleCheckIcon />
            <AlertTitle>The snippet is installed</AlertTitle>
            <AlertDescription>Open the site to comment, or share the link with your client.</AlertDescription>
          </Alert>
        ) : (
          <Alert variant="destructive">
            <CircleXIcon />
            <AlertTitle>Could not find the snippet</AlertTitle>
            <AlertDescription>{check.reason}</AlertDescription>
          </Alert>
        ))}
    </div>
  );
}

function Step({ n, title, description, done, children }: { n: number; title: string; description: string; done: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-3 border-t pt-4 first:border-t-0 first:pt-0">
      <span
        className={cn(
          'flex size-6 flex-none items-center justify-center rounded-full text-xs font-medium tabular-nums',
          done ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
        )}
      >
        {done ? <CheckIcon className="size-3.5" aria-label="Done" /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <h3 className="font-medium">{title}</h3>
          <p className="text-muted-foreground">{description}</p>
        </div>
        {children}
      </div>
    </li>
  );
}

/** What a new project shows in place of its comments until the widget runs on staging. */
export function FirstSteps({ project, onChange, onShare }: ProjectProps & { onShare: () => void }) {
  const hasHost = project.allowedHosts.length > 0;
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
          <Step n={1} done={hasHost} title="Add the staging address" description="The widget works only on the addresses you list. Leave the live one out, and its visitors never see it.">
            <HostsField project={project} onChange={onChange} />
          </Step>
          <Step n={2} done={false} title="Paste the snippet" description="Put it in the head code of the whole site, then publish to staging.">
            <SnippetField project={project} />
            {hasHost && (
              <>
                <p className="flex items-center gap-2 text-muted-foreground" role="status">
                  <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Waiting for the widget. Open the published site and this page updates by itself.
                </p>
                <InstallCheck project={project} onChange={onChange} />
              </>
            )}
          </Step>
          <Step n={3} done={false} title="Share the link" description="Your client needs no account, only a name and an email.">
            <div>
              <Button type="button" variant="outline" disabled={!hasHost} onClick={onShare}>
                <Share2Icon data-icon="inline-start" />
                Get the link
              </Button>
            </div>
          </Step>
        </ol>
      </CardContent>
    </Card>
  );
}
