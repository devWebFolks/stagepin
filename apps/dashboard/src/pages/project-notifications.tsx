import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CircleCheckIcon, Loader2Icon, MailIcon, SendIcon, UnplugIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ProjectDTO, ProjectNotificationsResponse, AuthorizeResponse, SlackChannelDTO, VideoAccountDTO } from '@stagepin/shared/schemas';
import { api, load } from '../api';
import { navigate } from '../router';
import { ErrorText } from '@/components/page';
import { REQUEST_PATH } from '@/components/plans';
import { SlackIcon } from '@/components/slack-icon';
import { VimeoIcon } from '@/components/vimeo-icon';
import { AsanaIcon, JiraIcon, TrelloIcon } from '@/components/tracker-icons';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { useKept } from '@/lib/kept';
import { rememberSite } from './OAuthCallback';

const SLACK_APPS_URL = 'https://api.slack.com/apps';

/** Services as rows of one list, with a line between them. */
const ROWS = 'divide-y *:py-4 *:first:pt-0 *:last:pb-0';

/**
 * Services this site works with: where alerts about new comments go, and where screen recordings
 * are kept. Slack works, email is announced and joins later.
 */
export function NotificationsCards({ project }: { project: ProjectDTO }) {
  const path = `/projects/${project.id}/notifications`;
  const [state, setState] = useKept<ProjectNotificationsResponse>(path);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    load<ProjectNotificationsResponse>(path)
      .then((res) => alive && setState(res))
      .catch((err) => alive && setError(errorText(err, 'Could not load notification settings')));
    return () => {
      alive = false;
    };
  }, [path]);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>New comments</h2>
          </CardTitle>
          <CardDescription>Find out about new comments and replies on this site without opening it.</CardDescription>
        </CardHeader>
        <CardContent className={ROWS}>
          {error && <ErrorText>{error}</ErrorText>}
          {!state && !error && <Skeleton className="h-14 w-full" />}
          {state && <SlackRow project={project} state={state} onChange={setState} />}
          {/* Needs a bigger mail plan. The hourly summary to the owner does go out today. */}
          <SoonRow icon={<MailIcon className="size-4 text-muted-foreground" />} title="Email notifications">
            New comments and replies in the inbox of everyone on the team. For now, only the site's owner gets a summary of
            comments left through a link.
          </SoonRow>
        </CardContent>
      </Card>
      {/* Without our app's keys on the server there is nothing to connect. */}
      {state?.vimeo?.available && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Screen recordings</h2>
            </CardTitle>
            <CardDescription>Comments can have a recording of the screen and voice, kept in your Vimeo account.</CardDescription>
          </CardHeader>
          <CardContent>
            <VimeoRow project={project} vimeo={state.vimeo} onChange={setState} />
          </CardContent>
        </Card>
      )}
    </>
  );
}

type VimeoRowProps = { project: ProjectDTO; vimeo: VideoAccountDTO; onChange: (s: ProjectNotificationsResponse) => void };

/** One account for all sites of an owner, so only the owner connects it. */
function VimeoRow({ project, vimeo, onChange }: VimeoRowProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/projects/${project.id}/notifications/vimeo`;
  const isOwner = project.role === 'owner';
  // Part of Unlimited, by the plan of the site's owner.
  const locked = project.plan === 'free' && !vimeo.connected;
  useBackButton(() => setBusy(null));

  const connect = async () => {
    setBusy('connect');
    setError(null);
    try {
      const { url } = await api<AuthorizeResponse>('POST', `${base}/authorize`);
      rememberSite('vimeo', project.id);
      // The button stays busy while the browser leaves the page.
      location.assign(url);
    } catch (err) {
      setError(errorText(err, 'Could not open Vimeo'));
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setConfirming(false);
    setBusy('disconnect');
    setError(null);
    try {
      onChange(await api<ProjectNotificationsResponse>('DELETE', base));
      toast.success('Vimeo disconnected');
    } catch (err) {
      setError(errorText(err, 'Could not disconnect Vimeo'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-9 items-center justify-center rounded-md bg-muted" aria-hidden="true">
          <VimeoIcon className="size-4" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2 font-medium">
            Vimeo
            {vimeo.connected && (
              <Badge variant="outline">
                <CircleCheckIcon data-icon="inline-start" className="text-success" />
                Connected
              </Badge>
            )}
            {locked && <Badge variant="secondary">Unlimited</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            {locked ? (
              'Part of the Unlimited plan.'
            ) : vimeo.connected ? (
              <span title={vimeo.connectedAt ? `Connected ${formatDateTime(vimeo.connectedAt)}` : undefined}>Videos go to {vimeo.account}</span>
            ) : isOwner ? (
              'Connect once for all your sites.'
            ) : (
              "The site's owner can connect it."
            )}
          </p>
        </div>
        {isOwner &&
          (locked ? (
            <Button variant="outline" onClick={() => navigate(REQUEST_PATH)}>
              Request access
            </Button>
          ) : vimeo.connected ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={connect}>
                {busy === 'connect' && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                Change account
              </Button>
              <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setConfirming(true)}>
                <UnplugIcon data-icon="inline-start" />
                Disconnect
              </Button>
            </div>
          ) : (
            <Button variant="outline" disabled={busy !== null} onClick={connect}>
              {busy === 'connect' && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              Connect Vimeo
            </Button>
          ))}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Vimeo?</AlertDialogTitle>
            <AlertDialogDescription>Nobody can record on any of your sites until you connect again. Videos already made stay in Vimeo and keep playing.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={disconnect}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Coming back from a service with the browser's Back button can restore the page as it was left. */
function useBackButton(onBack: () => void) {
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && onBack();
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
}

type SoonRowProps = { icon: ReactNode; title: string; children: ReactNode };

/** A service that is announced but does not work yet: nothing to click. */
function SoonRow({ icon, title, children }: SoonRowProps) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted" aria-hidden="true">
        {icon}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center justify-between gap-2 font-medium text-muted-foreground">
          {title}
          <Badge variant="secondary" className="font-normal text-muted-foreground">
            Coming soon
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

/** Where comments will become tasks. All announced, none works yet. */
export function TrackersCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Task trackers</h2>
        </CardTitle>
        <CardDescription>Turn comments on this site into tasks where your team already works.</CardDescription>
      </CardHeader>
      <CardContent className={ROWS}>
        <SoonRow icon={<JiraIcon className="size-4" />} title="Jira">
          Comments become issues in the project you pick.
        </SoonRow>
        <SoonRow icon={<TrelloIcon className="size-4" />} title="Trello">
          Comments become cards on the board you pick.
        </SoonRow>
        <SoonRow icon={<AsanaIcon className="size-4" />} title="Asana">
          Comments become tasks in the project you pick.
        </SoonRow>
      </CardContent>
    </Card>
  );
}

/** Where alerts go, in the words we have: the channel, or the tail of a webhook pasted by hand. */
function slackPlace(slack: SlackChannelDTO): string {
  if (!slack.channel) return `Alerts go to the channel of the webhook ${slack.hint}`;
  return `Alerts go to ${slack.channel}${slack.team ? ` in ${slack.team}` : ''}`;
}

type RowProps = { project: ProjectDTO; state: ProjectNotificationsResponse; onChange: (s: ProjectNotificationsResponse) => void };

function SlackRow({ project, state, onChange }: RowProps) {
  const { slack } = state;
  const [connecting, setConnecting] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'test' | 'disconnect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/projects/${project.id}/notifications/slack`;

  // One click: Slack asks for the workspace and channel and sends the browser back to
  // /slack/callback. Without the Slack app's keys on the server, people paste a webhook.
  const connect = async () => {
    if (!slack.oneClick) return setConnecting(true);
    setBusy('connect');
    setError(null);
    try {
      const { url } = await api<AuthorizeResponse>('POST', `${base}/authorize`);
      rememberSite('slack', project.id);
      // The button stays busy while the browser leaves the page.
      location.assign(url);
    } catch (err) {
      setError(errorText(err, 'Could not open Slack'));
      setBusy(null);
    }
  };

  useBackButton(() => setBusy(null));

  const sendTest = async () => {
    setBusy('test');
    setError(null);
    try {
      await api<void>('POST', `${base}/test`);
      toast.success('Test message sent to Slack');
    } catch (err) {
      setError(errorText(err, 'Could not send the test message'));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setConfirmingDisconnect(false);
    setBusy('disconnect');
    setError(null);
    try {
      onChange(await api<ProjectNotificationsResponse>('DELETE', base));
      toast.success('Slack disconnected');
    } catch (err) {
      setError(errorText(err, 'Could not disconnect Slack'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-9 items-center justify-center rounded-md bg-muted" aria-hidden="true">
          <SlackIcon className="size-4" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2 font-medium">
            Slack
            {slack.connected && (
              <Badge variant="outline">
                <CircleCheckIcon data-icon="inline-start" className="text-success" />
                Connected
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {slack.connected ? (
              <span title={slack.connectedAt ? `Connected ${formatDateTime(slack.connectedAt)}` : undefined}>
                {slackPlace(slack)}
              </span>
            ) : (
              'Every new comment and reply, right away, in the channel you pick.'
            )}
          </p>
        </div>
        {slack.connected ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={sendTest}>
              {busy === 'test' ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
              Send test
            </Button>
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={connect}>
              {busy === 'connect' && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {slack.oneClick ? 'Change channel' : 'Change'}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setConfirmingDisconnect(true)}>
              <UnplugIcon data-icon="inline-start" />
              Disconnect
            </Button>
          </div>
        ) : (
          <Button disabled={busy !== null} onClick={connect}>
            {busy === 'connect' && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            Connect Slack
          </Button>
        )}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <ConnectSlackDialog
        open={connecting}
        onOpenChange={setConnecting}
        path={base}
        onConnected={(next) => {
          setConnecting(false);
          setError(null);
          onChange(next);
          toast.success('Slack connected. We sent a test message to the channel.');
        }}
      />
      <AlertDialog open={confirmingDisconnect} onOpenChange={setConfirmingDisconnect}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Slack?</AlertDialogTitle>
            <AlertDialogDescription>New comments on {project.name} stop showing up in the Slack channel.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={disconnect}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  path: string;
  onConnected: (next: ProjectNotificationsResponse) => void;
};

/** Pasting an Incoming Webhook URL; the API sends a test message before it saves it. */
function ConnectSlackDialog({ open, onOpenChange, path, onConnected }: DialogProps) {
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrl('');
    setError(null);
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onConnected(await api<ProjectNotificationsResponse>('POST', path, { webhookUrl: url.trim() }));
    } catch (err) {
      setError(errorText(err, 'Could not connect Slack'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Connect Slack</DialogTitle>
            <DialogDescription>Alerts go to one channel through a Slack Incoming Webhook.</DialogDescription>
          </DialogHeader>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground">
            <li>
              Open{' '}
              <a className="text-foreground underline underline-offset-4" href={SLACK_APPS_URL} target="_blank" rel="noreferrer">
                Slack apps
              </a>{' '}
              and create an app from scratch in your workspace.
            </li>
            <li>Turn on Incoming Webhooks, then Add New Webhook and pick the channel.</li>
            <li>Copy the webhook URL and paste it below.</li>
          </ol>
          <div className="flex flex-col gap-2">
            <Label htmlFor="slack-webhook">Webhook URL</Label>
            <Input
              id="slack-webhook"
              type="url"
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="https://hooks.slack.com/services/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoFocus
            />
            {error && <ErrorText>{error}</ErrorText>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !url.trim()}>
              {saving && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              Connect and send test
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
