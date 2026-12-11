import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowLeftIcon,
  CircleCheckIcon,
  CircleXIcon,
  Loader2Icon,
  PlusIcon,
  XIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  InstallCheckResponse,
  ProjectDTO,
  ProjectResponse,
} from '@stagepin/shared/schemas';
import { normalizeHost } from '@stagepin/shared/schemas';
import { api, RequestError, WIDGET_URL } from '../api';
import { href, navigate } from '../router';
import { CopyButton } from '@/components/copy-button';
import { Comments } from './project-comments';
import { Sharing } from './project-sharing';
import { ErrorText, PageHeader, TableSkeleton } from '@/components/page';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export type Tab = 'setup' | 'links' | 'comments';

function errorText(err: unknown, fallback: string): string {
  // Validation messages arrive as "field.path: message"; people need only the message.
  return err instanceof RequestError ? err.message.replace(/^[\w.]+: /, '') : fallback;
}

export function ProjectPage({ id, tab }: { id: string; tab: Tab }) {
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ProjectResponse>('GET', `/projects/${id}`)
      .then((d) => setProject(d.project))
      .catch((err) => setError(errorText(err, 'Could not load the project')));
  }, [id]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!project) return <TableSkeleton rows={4} />;

  const go = (t: Tab) => navigate(t === 'setup' ? `/projects/${id}` : `/projects/${id}/${t}`);
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <a
          href={href('/projects')}
          className="inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={(e) => {
            e.preventDefault();
            navigate('/projects');
          }}
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          All projects
        </a>
        <PageHeader
          title={project.name}
          description={
            project.openComments > 0
              ? `${project.openComments} open ${project.openComments === 1 ? 'comment' : 'comments'}`
              : 'No open comments'
          }
        />
      </div>
      <Tabs value={tab} onValueChange={(value) => go(value as Tab)}>
        <TabsList variant="line" className="w-full justify-start border-b pb-1">
          <TabsTrigger value="setup" className="flex-none px-3">
            Setup
          </TabsTrigger>
          <TabsTrigger value="links" className="flex-none px-3">
            Sharing
          </TabsTrigger>
          <TabsTrigger value="comments" className="flex-none px-3">
            Comments
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'setup' && <Setup project={project} onChange={setProject} />}
      {tab === 'links' && <Sharing project={project} />}
      {tab === 'comments' && <Comments project={project} />}
    </section>
  );
}

/** A numbered step of the setup: what to do, then the control that does it. */
function Step({ n, title, description, children }: { n: number; title: string; description: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="flex size-6 flex-none items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground tabular-nums">
            {n}
          </span>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

function Setup({ project, onChange }: { project: ProjectDTO; onChange: (p: ProjectDTO) => void }) {
  const [hosts, setHosts] = useState(project.allowedHosts);
  const [newHost, setNewHost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checkUrl, setCheckUrl] = useState(project.allowedHosts[0] ? `https://${project.allowedHosts[0]}/` : '');
  const [check, setCheck] = useState<InstallCheckResponse | null>(null);
  const [checking, setChecking] = useState(false);

  const snippet = `<script defer src="${WIDGET_URL}" data-project="${project.publicKey}"></script>`;

  const save = async (next: string[]) => {
    setError(null);
    try {
      const { project: updated } = await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { allowedHosts: next });
      setHosts(updated.allowedHosts);
      onChange(updated);
      toast.success('Staging hosts saved');
    } catch (err) {
      setError(errorText(err, 'Could not save the hosts'));
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const host = normalizeHost(newHost);
    if (!host) return;
    if (!hosts.includes(host)) await save([...hosts, host]);
    setNewHost('');
  };

  const runCheck = async (e: FormEvent) => {
    e.preventDefault();
    setCheck(null);
    setChecking(true);
    try {
      setCheck(await api<InstallCheckResponse>('POST', `/projects/${project.id}/install-check`, { url: checkUrl }));
    } catch (err) {
      setCheck({ installed: false, reason: errorText(err, 'Check failed') });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Step
        n={1}
        title="Staging hosts"
        description={
          <>
            Exact hostnames where the widget may run, for example <code className="font-mono text-xs">acme.webflow.io</code>. No
            wildcards. The widget renders nothing on any other host, including production.
          </>
        }
      >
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
          <div className="flex min-w-64 flex-1 flex-col gap-2">
            <Label htmlFor="new-host">Add staging host</Label>
            <Input
              id="new-host"
              value={newHost}
              placeholder="acme.webflow.io or https://acme.webflow.io/"
              onChange={(e) => setNewHost(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            <PlusIcon data-icon="inline-start" />
            Add
          </Button>
        </form>
        {error && <ErrorText>{error}</ErrorText>}
      </Step>

      <Step n={2} title="Embed snippet" description="Paste into site-wide head code and publish to staging.">
        <pre data-testid="snippet" className="overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
          <code>{snippet}</code>
        </pre>
        <div>
          <CopyButton text={snippet} label="Copy snippet" />
        </div>
      </Step>

      <Step n={3} title="Install check" description="We load the staging page and look for the snippet.">
        <form onSubmit={runCheck} className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-64 flex-1 flex-col gap-2">
            <Label htmlFor="check-url">Staging page URL</Label>
            <Input id="check-url" type="url" required value={checkUrl} onChange={(e) => setCheckUrl(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={checking} aria-busy={checking}>
            {checking && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
            {checking ? 'Checking…' : 'Check'}
          </Button>
        </form>
        {checking && (
          <p className="text-sm text-muted-foreground" role="status">
            Loading the staging page and looking for the snippet…
          </p>
        )}
        {check &&
          (check.installed ? (
            <Alert>
              <CircleCheckIcon className="text-emerald-600" />
              <AlertTitle>The snippet is installed.</AlertTitle>
              <AlertDescription>Open the staging site and sign in with ?stagepin=signin, or send a review link.</AlertDescription>
            </Alert>
          ) : (
            <Alert variant="destructive">
              <CircleXIcon />
              <AlertTitle>Not found</AlertTitle>
              <AlertDescription>{check.reason}</AlertDescription>
            </Alert>
          ))}
      </Step>
    </div>
  );
}
