import { useState, type FormEvent } from 'react';
import { ArchiveIcon, ArchiveRestoreIcon } from 'lucide-react';
import { toast } from 'sonner';
import { ARCHIVE_KEPT_DAYS, AUTO_ARCHIVE_DAYS, type ProjectDTO, type ProjectResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { HostedSite, HostsField, hostsText, InstallCode } from './project-install';
import { NotificationsCard, TrackersCard } from './project-notifications';
import { RecordingsCard } from './project-recordings';
import { EXTENSION_TEXT, ExtensionSetup } from '@/components/extension-setup';
import { INSTALL_TEXT } from '@/components/install-code';
import { ErrorText } from '@/components/page';
import { SiteLimitDialog } from '@/components/plans';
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { errorText } from '@/lib/errors';
import { formatDeletionDay } from '@/lib/format';
import { useSites } from '@/lib/sites';

type SectionProps = { project: ProjectDTO; onChange: (p: ProjectDTO) => void };

/** The code first, as that is what people come for, then the way without it (not on Free), then where it works. */
export function InstallSection({ project, onChange }: SectionProps) {
  if (project.hosted) return <HostedSite project={project} onChange={onChange} />;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Code snippet</h2>
          </CardTitle>
          <CardDescription>{INSTALL_TEXT}</CardDescription>
        </CardHeader>
        <CardContent>
          <InstallCode project={project} onChange={onChange} />
        </CardContent>
      </Card>
      {project.plan !== 'free' && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Chrome extension</h2>
            </CardTitle>
            <CardDescription>{EXTENSION_TEXT}</CardDescription>
          </CardHeader>
          <CardContent>
            <ExtensionSetup site={project} onChange={onChange} quiet />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{project.allowedHosts.length > 1 ? 'URL addresses' : 'URL address'}</h2>
          </CardTitle>
          <CardDescription>{hostsText(project)}</CardDescription>
        </CardHeader>
        <CardContent>
          <HostsField project={project} onChange={onChange} />
        </CardContent>
      </Card>
    </div>
  );
}

export function NotificationsSection({ project }: { project: ProjectDTO }) {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <NotificationsCard project={project} />
      <TrackersCard />
    </div>
  );
}

export function Settings({ project, onChange }: SectionProps) {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <NameCard project={project} onChange={onChange} />
      <ScreenshotsCard project={project} onChange={onChange} />
      <RecordingsCard project={project} />
      {project.role === 'owner' && <ArchiveCard project={project} onChange={onChange} />}
    </div>
  );
}

function NameCard({ project, onChange }: SectionProps) {
  const [name, setName] = useState(project.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = name.trim();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!next || next === project.name) return;
    setSaving(true);
    setError(null);
    try {
      onChange((await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { name: next })).project);
      toast.success('Site renamed');
    } catch (err) {
      setError(errorText(err, 'Could not save the name'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>General</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="flex flex-col gap-2">
          <Label htmlFor="site-name">Site name</Label>
          <div className="flex gap-2">
            <Input id="site-name" required maxLength={120} className="max-w-sm" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" disabled={saving || !next || next === project.name}>
              Save
            </Button>
          </div>
          {error && <ErrorText>{error}</ErrorText>}
        </form>
      </CardContent>
    </Card>
  );
}

function ScreenshotsCard({ project, onChange }: { project: ProjectDTO; onChange: (p: ProjectDTO) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (autoScreenshot: boolean) => {
    setSaving(true);
    setError(null);
    try {
      onChange((await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { autoScreenshot })).project);
      toast.success(autoScreenshot ? 'Automatic screenshots are on' : 'Automatic screenshots are off');
    } catch (err) {
      setError(errorText(err, 'Could not save the setting'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Screenshots</h2>
        </CardTitle>
        <CardDescription>
          Each new comment comes with a picture of what its author saw on the page. The comment form does not say so, so let
          your reviewers know.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="auto-screenshot">Take a screenshot with every comment</Label>
          <Switch id="auto-screenshot" checked={project.autoScreenshot !== false} disabled={saving} onCheckedChange={(on) => void save(on)} />
        </div>
        {error && <ErrorText>{error}</ErrorText>}
      </CardContent>
    </Card>
  );
}

function ArchiveCard({ project, onChange }: { project: ProjectDTO; onChange: (p: ProjectDTO) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limited, setLimited] = useState(false);
  const { full } = useSites();
  const archived = project.archivedAt !== null;

  const setArchived = async (next: boolean) => {
    setConfirming(false);
    setSaving(true);
    setError(null);
    try {
      onChange((await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { archived: next })).project);
      toast.success(next ? 'Site archived' : 'Site restored');
    } catch (err) {
      setError(errorText(err, next ? 'Could not archive the site' : 'Could not restore the site'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Archive</h2>
        </CardTitle>
        <CardDescription>
          {archived
            ? `${project.autoArchived ? `Nobody used this site for ${AUTO_ARCHIVE_DAYS} days, so it was archived automatically.` : 'This site is archived.'} The widget is off. The site will be deleted with its comments and files after ${formatDeletionDay(project.archivedAt!)}, unless you restore it.`
            : `For a finished site. The widget turns off, and you can restore the site within ${ARCHIVE_KEPT_DAYS} days. After that it is deleted with its comments and files. A site nobody uses for ${AUTO_ARCHIVE_DAYS} days is archived automatically.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        {archived ? (
          <Button variant="outline" disabled={saving} onClick={() => (full ? setLimited(true) : void setArchived(false))}>
            <ArchiveRestoreIcon data-icon="inline-start" />
            Restore site
          </Button>
        ) : (
          <Button variant="outline" disabled={saving} onClick={() => setConfirming(true)}>
            <ArchiveIcon data-icon="inline-start" />
            Archive site
          </Button>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </CardContent>
      <SiteLimitDialog open={limited} onClose={() => setLimited(false)} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {project.name}?</AlertDialogTitle>
            <AlertDialogDescription>The widget turns off on the staging site, for everyone with the link too. You can restore the site from Archive within {ARCHIVE_KEPT_DAYS} days. After that it is deleted with its comments and files.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => setArchived(true)}>
              Archive site
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
