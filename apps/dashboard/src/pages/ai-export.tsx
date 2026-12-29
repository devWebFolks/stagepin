import { useEffect, useState } from 'react';
import { BotIcon, ChevronDownIcon, CopyIcon, DownloadIcon, Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type { AgentKeyResponse, ExportCommentsResponse, ProjectCommentRow, ProjectDTO } from '@stagepin/shared/schemas';
import { api, API_URL } from '../api';
import { CopyButton } from '@/components/copy-button';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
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

const FileName = ({ children }: { children: string }) => <code className="font-mono text-xs">{children}</code>;

type ConnectProps = { project: ProjectDTO; open: boolean; onOpenChange: (open: boolean) => void };

/** Sets an agent up to take the comments of this site itself, over MCP, with a key of its own. */
function ConnectAgent({ project, open, onOpenChange }: ConnectProps) {
  const path = `/projects/${project.id}/agent-key`;
  const [agent, setAgent] = useState<AgentKeyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError(null);
    api<AgentKeyResponse>('POST', path)
      .then((next) => alive && setAgent(next))
      .catch((err) => alive && setError(errorText(err, 'Could not make a key for the agent')));
    return () => {
      alive = false;
    };
  }, [open, path]);

  const disconnect = async () => {
    setRemoving(true);
    setError(null);
    try {
      await api<void>('DELETE', path);
      setAgent(null);
      onOpenChange(false);
      toast.success('Agent disconnected. Its key no longer works.');
    } catch (err) {
      setError(errorText(err, 'Could not disconnect the agent'));
    } finally {
      setRemoving(false);
    }
  };

  const url = `${API_URL}/v1/mcp`;
  const authorization = `Bearer ${agent?.key}`;
  const server = serverName(project);
  const headers = { Authorization: authorization };
  const json = (entry: object) => JSON.stringify({ mcpServers: { [server]: entry } }, null, 2);
  // Each agent names the same address and key in its own way.
  const agents = [
    {
      id: 'claude',
      name: 'Claude Code',
      step: <>Run this once in the folder with the site&apos;s code:</>,
      code: `claude mcp add --transport http ${server} ${url} --header "Authorization: ${authorization}"`,
    },
    {
      id: 'codex',
      name: 'Codex',
      step: <>Add this to <FileName>~/.codex/config.toml</FileName>, the settings of Codex from ChatGPT:</>,
      code: `[mcp_servers.${server}]\nurl = ${JSON.stringify(url)}\nhttp_headers = { Authorization = ${JSON.stringify(authorization)} }`,
    },
    {
      id: 'cursor',
      name: 'Cursor',
      step: <>Add this to <FileName>.cursor/mcp.json</FileName>. Most other agents take the same text in their MCP settings.</>,
      code: json({ type: 'http', url, headers }),
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      step: <>Add this to <FileName>~/.gemini/config/mcp_config.json</FileName>:</>,
      code: json({ serverUrl: url, headers }),
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg *:min-w-0">
        <DialogHeader>
          <DialogTitle>Connect an AI agent</DialogTitle>
        </DialogHeader>
        {error && <ErrorText>{error}</ErrorText>}
        {!agent && !error && <Skeleton className="h-52 w-full" />}
        {agent && (
          <>
            <Tabs defaultValue="claude" className="gap-3">
              <TabsList className="max-w-full justify-start overflow-x-auto">
                {agents.map(({ id, name }) => (
                  <TabsTrigger key={id} value={id}>
                    {name}
                  </TabsTrigger>
                ))}
              </TabsList>
              {agents.map(({ id, step, code }) => (
                <TabsContent key={id} value={id} className="flex flex-col gap-2">
                  <p className="text-sm wrap-anywhere">1. {step}</p>
                  <Code name={`agent-${id}`} text={code} />
                </TabsContent>
              ))}
            </Tabs>
            <div className="flex flex-col gap-2">
              <p className="text-sm">2. Then ask the agent:</p>
              <Code name="agent-ask" text={`Fix the open ${BRAND.name} comments for ${project.name}`} />
            </div>
            <p className="text-sm text-muted-foreground">
              The key works only for this site, and what the agent marks shows under your name. Keep the key out of the site&apos;s repository.
            </p>
            <DialogFooter className="items-center sm:justify-between">
              <span className="text-sm text-muted-foreground">{agent.lastUsedAt ? `Last used ${formatRelative(agent.lastUsedAt)}` : 'Not used yet'}</span>
              <Button type="button" variant="outline" disabled={removing} onClick={() => void disconnect()}>
                {agent.lastUsedAt ? 'Disconnect' : 'Remove the key'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
