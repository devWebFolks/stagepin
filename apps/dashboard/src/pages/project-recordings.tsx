import { useEffect, useState } from 'react';
import { CircleCheckIcon, Loader2Icon, UnplugIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { AuthorizeResponse, ProjectDTO, VideoAccountDTO } from '@stagepin/shared/schemas';
import { api, load } from '../api';
import { navigate } from '../router';
import { DriveIcon } from '@/components/drive-icon';
import { ErrorText } from '@/components/page';
import { REQUEST_PATH } from '@/components/plans';
import { VimeoIcon } from '@/components/vimeo-icon';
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
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { useKept } from '@/lib/kept';
import { rememberSite } from './OAuthCallback';
import { ROWS, SoonRow, useBackButton } from './project-notifications';

/** Where screen recordings are kept. Until an account is connected, nobody sees Record on the site. */
export function RecordingsCard({ project }: { project: ProjectDTO }) {
  const path = `/projects/${project.id}/recordings`;
  const [account, setAccount] = useKept<VideoAccountDTO>(path);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    load<VideoAccountDTO>(path)
      .then((res) => alive && setAccount(res))
      .catch((err) => alive && setError(errorText(err, 'Could not load where recordings are kept')));
    return () => {
      alive = false;
    };
  }, [path]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Screen recordings</h2>
        </CardTitle>
        <CardDescription>Comments can have a video of the screen and voice, kept in your own account.</CardDescription>
      </CardHeader>
      <CardContent className={ROWS}>
        {error && <ErrorText>{error}</ErrorText>}
        {!account && !error && <Skeleton className="h-14 w-full" />}
        {/* Without our Google app's keys on the server there is nothing to connect. */}
        {account?.available && <DriveRow project={project} account={account} onChange={setAccount} />}
        <SoonRow icon={<VimeoIcon className="size-4" />} title="Vimeo">
          Videos go to your Vimeo account.
        </SoonRow>
      </CardContent>
    </Card>
  );
}

type RowProps = { project: ProjectDTO; account: VideoAccountDTO; onChange: (next: VideoAccountDTO) => void };

/** One account for all sites of an owner, so only the owner connects it. */
function DriveRow({ project, account, onChange }: RowProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'disconnect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/projects/${project.id}/recordings`;
  const connected = account.kind === 'drive';
  const isOwner = project.role === 'owner';
  // Part of Unlimited, by the plan of the site's owner.
  const locked = project.plan === 'free' && !connected;
  useBackButton(() => setBusy(null));

  const connect = async () => {
    setBusy('connect');
    setError(null);
    try {
      const { url } = await api<AuthorizeResponse>('POST', `${base}/drive/authorize`);
      rememberSite('drive', project.id);
      // The button stays busy while the browser leaves the page.
      location.assign(url);
    } catch (err) {
      setError(errorText(err, 'Could not open Google Drive'));
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setConfirming(false);
    setBusy('disconnect');
    setError(null);
    try {
      onChange(await api<VideoAccountDTO>('DELETE', base));
      toast.success('Google Drive disconnected');
    } catch (err) {
      setError(errorText(err, 'Could not disconnect Google Drive'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-9 items-center justify-center rounded-md bg-muted" aria-hidden="true">
          <DriveIcon className="size-4" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2 font-medium">
            Google Drive
            {connected && (
              <Badge variant="outline">
                <CircleCheckIcon data-icon="inline-start" className="text-success" />
                Connected
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {locked ? (
              'Part of the Unlimited plan.'
            ) : connected ? (
              <span title={account.connectedAt ? `Connected ${formatDateTime(account.connectedAt)}` : undefined}>Videos go to {account.account}</span>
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
          ) : connected ? (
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
              Connect Google Drive
            </Button>
          ))}
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Google Drive?</AlertDialogTitle>
            <AlertDialogDescription>Nobody can record on any of your sites until you connect again. Videos already made stay in Google Drive and keep playing.</AlertDialogDescription>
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
