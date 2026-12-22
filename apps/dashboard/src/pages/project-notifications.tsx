import { useEffect, useState, type FormEvent } from 'react';
import { HashIcon, Loader2Icon, SendIcon, UnplugIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ProjectDTO, ProjectNotificationsResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { ErrorText } from '@/components/page';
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

const SLACK_APPS_URL = 'https://api.slack.com/apps';

/**
 * Where this project sends alerts about new comments. One row per channel: Slack today,
 * email and other services join the same list later.
 */
export function NotificationsCard({ project }: { project: ProjectDTO }) {
  const [state, setState] = useState<ProjectNotificationsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<ProjectNotificationsResponse>('GET', `/projects/${project.id}/notifications`)
      .then((res) => alive && setState(res))
      .catch((err) => alive && setError(errorText(err, 'Could not load notification settings')));
    return () => {
      alive = false;
    };
  }, [project.id]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Notifications</h2>
        </CardTitle>
        <CardDescription>Find out about new comments and replies on this site without opening it.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && <ErrorText>{error}</ErrorText>}
        {!state && !error && <Skeleton className="h-14 w-full" />}
        {state && <SlackRow project={project} state={state} onChange={setState} />}
        <p className="text-sm text-muted-foreground">The site's owner also gets an email when someone comments through a link. It can arrive about an hour later.</p>
      </CardContent>
    </Card>
  );
}

type RowProps = { project: ProjectDTO; state: ProjectNotificationsResponse; onChange: (s: ProjectNotificationsResponse) => void };

function SlackRow({ project, state, onChange }: RowProps) {
  const { slack } = state;
  const [connecting, setConnecting] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [busy, setBusy] = useState<'test' | 'disconnect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/projects/${project.id}/notifications/slack`;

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
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-9 items-center justify-center rounded-md bg-muted" aria-hidden="true">
          <HashIcon className="size-4" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2 font-medium">
            Slack
            {slack.connected && <Badge variant="secondary">Connected</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            {slack.connected ? (
              <span title={slack.connectedAt ? `Connected ${formatDateTime(slack.connectedAt)}` : undefined}>
                Alerts go to the channel of the webhook {slack.hint}
              </span>
            ) : (
              'Every new comment and reply, right away, in one channel.'
            )}
          </p>
        </div>
        {slack.connected ? (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={sendTest}>
              {busy === 'test' ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
              Send test
            </Button>
            <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => setConnecting(true)}>
              Change
            </Button>
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setConfirmingDisconnect(true)}>
              <UnplugIcon data-icon="inline-start" />
              Disconnect
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={() => setConnecting(true)}>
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
