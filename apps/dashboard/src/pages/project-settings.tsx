import { useState } from 'react';
import { ArchiveIcon, ArchiveRestoreIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ProjectDTO, ProjectResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { HostsField, InstallCheck, SnippetField } from './project-install';
import { NotificationsCard } from './project-notifications';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { errorText } from '@/lib/errors';

export function Settings({ project, onChange }: { project: ProjectDTO; onChange: (p: ProjectDTO) => void }) {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Install</h2>
          </CardTitle>
          <CardDescription>
            List the staging hosts, paste the snippet into the site-wide head code and publish. On any other host, production
            included, the widget does nothing.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <HostsField project={project} onChange={onChange} />
          <Separator />
          <SnippetField project={project} />
          <Separator />
          <InstallCheck project={project} onChange={onChange} />
        </CardContent>
      </Card>
      <ScreenshotsCard project={project} onChange={onChange} />
      <NotificationsCard project={project} />
      <DangerZone project={project} onChange={onChange} />
    </div>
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
          Each new comment keeps a picture of the page as its author saw it. The comment form does not mention it, so tell your
          client if they should know.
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

function DangerZone({ project, onChange }: { project: ProjectDTO; onChange: (p: ProjectDTO) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archived = project.archivedAt !== null;

  const setArchived = async (next: boolean) => {
    setConfirming(false);
    setSaving(true);
    setError(null);
    try {
      onChange((await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { archived: next })).project);
      toast.success(next ? 'Project archived' : 'Project restored');
    } catch (err) {
      setError(errorText(err, next ? 'Could not archive the project' : 'Could not restore the project'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Danger zone</h2>
        </CardTitle>
        <CardDescription>
          {archived
            ? 'This project is archived: the widget is off on its staging hosts. Comments are kept.'
            : 'Archiving turns the widget off on the staging hosts. Comments are kept and you can restore the project here.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        {archived ? (
          <Button variant="outline" disabled={saving} onClick={() => setArchived(false)}>
            <ArchiveRestoreIcon data-icon="inline-start" />
            Restore project
          </Button>
        ) : (
          <Button variant="destructive" disabled={saving} onClick={() => setConfirming(true)}>
            <ArchiveIcon data-icon="inline-start" />
            Archive project
          </Button>
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </CardContent>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {project.name}?</AlertDialogTitle>
            <AlertDialogDescription>The widget stops loading on its staging hosts, for your client too.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => setArchived(true)}>
              Archive project
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
