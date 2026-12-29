import { useEffect, useState, type ReactNode } from 'react';
import { BotIcon, ChevronDownIcon, CopyIcon, DownloadIcon, Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type { AgentDTO, AgentsResponse, ExportCommentsResponse, ProjectCommentRow, ProjectDTO } from '@stagepin/shared/schemas';
import { api, API_URL } from '../api';
import { CopyButton } from '@/components/copy-button';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { copyComing, saveText } from '@/lib/copy';
import { errorText } from '@/lib/errors';
import { formatRelative } from '@/lib/format';

// Handing open comments to an AI agent: as a text to paste, as a file, or by letting the agent
// take them itself.

const plural = (n: number) => `${n} ${n === 1 ? 'comment' : 'comments'}`;

/** `acme-studio-comments.md`; letters of any alphabet stay. */
const fileName = (site: string) => `${site.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'site'}-comments.md`;

/** Copies or saves these comments with what an agent needs to know about each. */
export function useAiExport(project: ProjectDTO) {
  const [busy, setBusy] = useState(false);

  const run = async (rows: ProjectCommentRow[], job: (text: Promise<string>) => Promise<void>) => {
    setBusy(true);
    try {
      const ids = rows.map((r) => r.id);
      await job(api<ExportCommentsResponse>('POST', `/projects/${project.id}/comments/export`, { ids }).then((d) => d.markdown));
    } catch (err) {
      toast.error(errorText(err, 'Could not prepare the comments'));
    } finally {
      setBusy(false);
    }
  };
  const save = async (text: Promise<string>) => saveText(fileName(project.name), await text);

  return {
    busy,
    copy: (rows: ProjectCommentRow[]) =>
      run(rows, async (text) => {
        if (await copyComing(text)) {
          toast.success(`${plural(rows.length)} copied`, { description: "Paste them into an AI agent that has the site's code." });
        } else {
          // Too long to copy by hand.
          toast.error('Your browser did not let us copy', { action: { label: 'Download .md', onClick: () => void save(text) }, duration: 60_000, closeButton: true });
        }
      }),
    download: (rows: ProjectCommentRow[]) => run(rows, save),
  };
}

type Props = { project: ProjectDTO; /** The open comments on screen. */ rows: ProjectCommentRow[] };

/** One click for the usual way; the others are in the menu beside it. */
export function CopyForAi({ project, rows }: Props) {
  const { busy, copy, download } = useAiExport(project);
  const [connecting, setConnecting] = useState(false);
  const none = rows.length === 0;
  return (
    <div role="group" aria-label="Open comments for AI" className="flex">
      <Button
        type="button"
        variant="outline"
        className="rounded-r-none"
        disabled={busy || none}
        aria-busy={busy}
        title={none ? undefined : `Copy ${plural(rows.length)} with instructions for an AI agent`}
        onClick={() => void copy(rows)}
      >
        {busy ? <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" /> : <CopyIcon data-icon="inline-start" />}
        Copy for AI
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="outline" size="icon" className="-ml-px rounded-l-none" aria-label="More for AI" />}>
          <ChevronDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem disabled={busy || none} onClick={() => void download(rows)}>
            <DownloadIcon />
            Download .md
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setConnecting(true)}>
            <BotIcon />
            Connect an AI agent
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConnectAgent project={project} open={connecting} onOpenChange={setConnecting} />
    </div>
  );
}

/**
 * What the agent calls this connection. It carries the site's name, so that a second site does not take
 * the place of the first in the agent's settings. Short, because agents limit the length of tool names.
 */
function serverName(project: ProjectDTO) {
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20).replace(/^-+|-+$/g, '');
  return `${BRAND.slug}-${slug(project.name) || slug(project.id)}`;
}

function Code({ text, name }: { text: string; name: string }) {
  return (
    <div className="relative rounded-lg border bg-muted/50">
      <pre data-testid={name} className="overflow-x-auto p-3.5 pr-24 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
        <code>{text}</code>
      </pre>
      <div className="absolute top-2 right-2">
        <CopyButton text={text} />
      </div>
    </div>
  );
}

type ConnectProps = { project: ProjectDTO; open: boolean; onOpenChange: (open: boolean) => void };

/** Sets an agent up to take the comments of this site itself, over MCP. It signs in through the browser. */
function ConnectAgent({ project, open, onOpenChange }: ConnectProps) {
  const url = `${API_URL}/v1/mcp/${project.id}`;
  const server = serverName(project);
  const ask = <Code name="agent-ask" text={`Fix the open ${BRAND.name} comments for ${project.name}`} />;
  const agents = [
    {
      id: 'claude',
      name: 'Claude Code',
      // `get` calls the server, whose answer says where to sign in. Without it `login` looks at the root of the domain.
      steps: [
        ["Run this in the folder with the site's code, then press Allow in the browser:", <Code name="agent-command" text={`claude mcp add --transport http ${server} ${url} && claude mcp get ${server} && claude mcp login ${server}`} />],
        ['Ask the agent:', ask],
      ],
    },
    {
      id: 'codex',
      name: 'Codex',
      steps: [
        ['Run this in the terminal, then press Allow in the browser:', <Code name="agent-command" text={`codex mcp add ${server} --url ${url}`} />],
        ['Restart Codex, then ask it:', ask],
      ],
    },
    {
      id: 'cursor',
      name: 'Cursor',
      steps: [
        [
          'Add it to Cursor, press Connect there, then Allow in the browser:',
          // An address that Cursor opens itself, see cursor.com/docs/mcp/install-links.
          <Button variant="outline" className="self-start" nativeButton={false} render={<a href={`cursor://anysphere.cursor-deeplink/mcp/install?name=${server}&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`} />}>
            Add to Cursor
          </Button>,
        ],
        ['Ask the agent:', ask],
      ],
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      steps: [
        ['Run this in the terminal:', <Code name="agent-command" text={`npx -y add-mcp@2.8.0 ${url} -g -y -a antigravity -n ${server}`} />],
        ['Restart Antigravity. In Plugins, Installed press Authenticate, then Allow in the browser.', null],
        ['Ask the agent:', ask],
      ],
    },
  ] satisfies { id: string; name: string; steps: [string, ReactNode][] }[];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg *:min-w-0">
        <DialogHeader>
          <DialogTitle>Connect an AI agent</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="claude" className="gap-3">
          <TabsList className="max-w-full justify-start overflow-x-auto">
            {agents.map(({ id, name }) => (
              <TabsTrigger key={id} value={id}>
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          {agents.map(({ id, steps }) => (
            <TabsContent key={id} value={id}>
              <ol className="flex flex-col gap-4">
                {steps.map(([text, content], i) => (
                  <li key={text} className="flex flex-col gap-2">
                    <p className="text-sm">
                      {i + 1}. {text}
                    </p>
                    {content}
                  </li>
                ))}
              </ol>
            </TabsContent>
          ))}
        </Tabs>
        {open && <ConnectedAgents project={project} />}
      </DialogContent>
    </Dialog>
  );
}

/** The agents this person let in, with the way to put each out. Nothing while there are none. */
function ConnectedAgents({ project }: { project: ProjectDTO }) {
  const path = `/projects/${project.id}/agents`;
  const [agents, setAgents] = useState<AgentDTO[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<AgentsResponse>('GET', path)
        .then((d) => alive && (setAgents(d.agents), setError(null)))
        .catch((err) => alive && setError(errorText(err, 'Could not load the connected agents')));
    void load();
    // Back from pressing Allow in another tab.
    window.addEventListener('focus', load);
    return () => {
      alive = false;
      window.removeEventListener('focus', load);
    };
  }, [path]);

  const disconnect = async (agent: AgentDTO) => {
    setRemoving(agent.id);
    setError(null);
    try {
      await api<void>('DELETE', `${path}/${agent.id}`);
      setAgents((now) => now.filter((a) => a.id !== agent.id));
      toast.success(`${agent.name} disconnected`);
    } catch (err) {
      setError(errorText(err, 'Could not disconnect the agent'));
    } finally {
      setRemoving(null);
    }
  };

  if (agents.length === 0 && !error) return null;
  return (
    <DialogFooter className="flex-col sm:flex-col">
      {error && <ErrorText>{error}</ErrorText>}
      <ul className="flex flex-col gap-3" aria-label="Connected agents">
        {agents.map((agent) => (
          <li key={agent.id} className="flex items-center gap-3">
            <span className="flex min-w-0 flex-1 flex-col text-sm">
              <span className="truncate font-medium">{agent.name}</span>
              <span className="text-muted-foreground">{agent.lastUsedAt ? `Last used ${formatRelative(agent.lastUsedAt)}` : `Connected ${formatRelative(agent.createdAt)}, not used yet`}</span>
            </span>
            <Button type="button" variant="outline" size="sm" disabled={removing !== null} onClick={() => void disconnect(agent)} aria-label={`Disconnect ${agent.name}`}>
              Disconnect
            </Button>
          </li>
        ))}
      </ul>
    </DialogFooter>
  );
}
