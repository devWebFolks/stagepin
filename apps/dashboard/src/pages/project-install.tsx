import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CheckIcon, FileArchiveIcon, GlobeIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import { RETURN_GAP_MS, watchLive } from '@stagepin/shared/live';
import {
  HostnameSchema,
  siteAddress,
  type InstallCheckResponse,
  type ProjectDTO,
  type ProjectResponse,
} from '@stagepin/shared/schemas';
import { api } from '../api';
import { EXTENSION_TEXT, ExtensionSetup } from '@/components/extension-setup';
import { INSTALL_TEXT, InstallCheckStatus, SnippetField, useInstallCheck } from '@/components/install-code';
import { ErrorText } from '@/components/page';
import { UploadForm } from '@/components/site-archive';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { errorText } from '@/lib/errors';
import { readInstallMethod, saveInstallMethod, type InstallMethod } from '@/lib/extension';
import { formatDateTime, formatRelative } from '@/lib/format';
import { isInstalled } from '@/lib/install';
import { cn } from '@/lib/utils';

/** How often an open project page asks whether the widget has shown up on staging. */
const POLL_MS = 30_000;

type ProjectProps = { project: ProjectDTO; onChange: (p: ProjectDTO) => void };

/**
 * Watches for the widget until it is installed: looks for the snippet on the first staging
 * host now and when the person comes back to this tab, and polls for the widget's first
 * start, which also covers sites our server cannot open (a password, for example). It starts
 * for people who come by the site's link, not for every visitor.
 */
export function useInstallWatch(project: ProjectDTO | null, onChange: (p: ProjectDTO) => void) {
  const id = project?.id;
  const host = project?.allowedHosts[0];
  const url = host && siteAddress(host, project?.origins);
  const waiting = project !== null && !project.hosted && !project.archivedAt && !isInstalled(project) && url !== undefined;
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    if (!waiting || !id) return;
    let alive = true;
    const refresh = async () => {
      const { project: next } = await api<ProjectResponse>('GET', `/projects/${id}`);
      if (alive && isInstalled(next)) latest.current(next);
    };
    let lookedAt = 0;
    const look = async () => {
      if (Date.now() - lookedAt < RETURN_GAP_MS) return;
      lookedAt = Date.now();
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

/** One line for the project header, only when the widget does not run: that it works needs no words. */
export function InstallStatus({ project }: { project: ProjectDTO }) {
  if (project.archivedAt) return <span>{project.hosted ? 'Archived, the site is offline' : 'Archived, the widget is off'}</span>;
  return isInstalled(project) ? null : <span>{project.hosted ? 'Not uploaded yet' : 'Not installed yet'}</span>;
}

/** What the list of addresses means, for one or several. */
export const hostsText = (project: ProjectDTO) =>
  project.allowedHosts.length > 1 ? 'The widget works only on these addresses.' : 'The widget works only on this address.';

/** Where the widget works. An address changes in its own row; the field for a new one is there only while the site has none. */
export function HostsField({ project, onChange }: ProjectProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const hosts = project.allowedHosts;

  const save = async (next: string[]): Promise<void> => {
    setError(null);
    setSaving(true);
    try {
      onChange((await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { allowedHosts: next })).project);
      toast.success('Address saved');
      setEditing(null);
    } catch (err) {
      setError(errorText(err, 'Could not save the address'));
    } finally {
      setSaving(false);
    }
  };
  const edit = (host: string | null) => (setError(null), setEditing(host));

  if (hosts.length === 0) return <HostForm saving={saving} onSave={(typed) => void save([typed])} error={error} />;
  return (
    <div className="flex flex-col gap-2">
      <ul data-testid="hosts" className="divide-y rounded-lg border">
        {hosts.map((h) =>
          h === editing ? (
            <li key={h} className="p-3.5">
              <HostForm
                host={h}
                saving={saving}
                error={error}
                onCancel={() => edit(null)}
                // Sent as typed: the API also keeps http:// and the port, which the list does not show.
                onSave={(typed) => (typed === h ? edit(null) : void save(hosts.map((x) => (x === h ? typed : x))))}
              />
            </li>
          ) : (
            <li key={h} className="flex min-h-11 items-center gap-1 py-1.5 pr-1.5 pl-3.5">
              <GlobeIcon className="mr-2 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 font-medium break-all">{h}</span>
              <Button type="button" variant="ghost" size="sm" aria-label={`Change ${h}`} disabled={saving} onClick={() => edit(h)}>
                Change
              </Button>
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
          ),
        )}
      </ul>
      {error && !editing && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

type HostFormProps = { host?: string; saving: boolean; error: string | null; onSave: (typed: string) => void; onCancel?: () => void };

function HostForm({ host = '', saving, error, onSave, onCancel }: HostFormProps) {
  const [value, setValue] = useState(host);
  const [wrong, setWrong] = useState<string | null>(null);
  const problem = wrong ?? error;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const parsed = HostnameSchema.safeParse(value);
    if (!parsed.success) return setWrong(parsed.error.issues[0]?.message ?? 'That is not a site address');
    onSave(value.trim());
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" onKeyDown={(e) => e.key === 'Escape' && onCancel?.()}>
      <Label htmlFor="host">URL address</Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="host"
          className="h-9 min-w-48 flex-1"
          value={value}
          placeholder="acme.webflow.io"
          autoFocus={onCancel !== undefined}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="host-hint"
          aria-invalid={problem !== null}
          onChange={(e) => (setValue(e.target.value), setWrong(null))}
        />
        <Button type="submit" className="h-9" disabled={saving || !value.trim()}>
          Save
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" className="h-9" disabled={saving} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {problem && <ErrorText>{problem}</ErrorText>}
      <p id="host-hint" className="text-sm text-muted-foreground">
        For one part of a site, add its path: user.github.io/site
      </p>
    </form>
  );
}

/** A site that came as an archive: what is online, and a new version of it. */
export function HostedSite({ project, onChange }: ProjectProps) {
  const { upload } = project;
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>
          <h2>{upload ? 'Uploaded site' : 'Upload the site'}</h2>
        </CardTitle>
        <CardDescription>
          {upload ? 'Upload a new version here. The address, the link and the comments stay.' : 'Once the site is online, its comments show up here.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {upload && (
          <div className="flex items-center gap-3 rounded-lg border p-3.5">
            <FileArchiveIcon className="size-4 flex-none text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{upload.fileName}</p>
              <p className="text-sm break-all text-muted-foreground">
                <span title={formatDateTime(upload.uploadedAt)}>Uploaded {formatRelative(upload.uploadedAt)}</span> · {project.allowedHosts[0]}
              </p>
            </div>
          </div>
        )}
        {project.archivedAt ? (
          <p className="text-sm text-muted-foreground">Restore the site to upload a new version.</p>
        ) : (
          <UploadForm site={project} onChange={onChange} />
        )}
      </CardContent>
    </Card>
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
export function FirstSteps(props: ProjectProps) {
  // A site from an archive is here only when its upload did not finish.
  return props.project.hosted ? <HostedSite {...props} /> : <InstallSteps {...props} />;
}

function InstallSteps({ project, onChange }: ProjectProps) {
  // The extension is not part of Free.
  const free = project.plan === 'free';
  const [method, setMethod] = useState(() => (free ? 'snippet' : readInstallMethod(project.id)));
  const hasAddress = project.allowedHosts.length > 0;
  const choose = (next: InstallMethod) => {
    setMethod(next);
    saveInstallMethod(project.id, next);
  };
  const viaExtension = method === 'extension';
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
          <Step n={1} state={hasAddress ? 'done' : 'current'} title="Add the URL address" description={hostsText(project)}>
            <HostsField project={project} onChange={onChange} />
          </Step>
          <Step n={2} state={hasAddress ? 'current' : 'next'} title="Add bitmorepop to the site" description={viaExtension ? EXTENSION_TEXT : INSTALL_TEXT}>
            {free ? (
              <InstallCode project={project} onChange={onChange} />
            ) : (
              <Tabs value={method} onValueChange={(v) => choose(v as InstallMethod)} className="gap-4">
                <TabsList>
                  <TabsTrigger value="snippet" className="px-3">
                    Code snippet
                  </TabsTrigger>
                  <TabsTrigger value="extension" className="px-3">
                    Chrome extension
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="snippet">
                  <InstallCode project={project} onChange={onChange} />
                </TabsContent>
                <TabsContent value="extension">
                  <ExtensionSetup site={project} onChange={onChange} />
                </TabsContent>
              </Tabs>
            )}
          </Step>
          <Step
            n={3}
            state="next"
            title={viaExtension ? 'Invite the team' : 'Share the link'}
            description={
              viaExtension
                ? 'The Share button appears here once comments are on. Each teammate adds the extension too.'
                : 'The Share button appears here once the widget is installed. Reviewers need no account, only a name and an email.'
            }
          />
        </ol>
      </CardContent>
    </Card>
  );
}
