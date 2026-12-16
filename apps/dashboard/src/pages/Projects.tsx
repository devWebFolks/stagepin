import { useEffect, useState, type FormEvent } from 'react';
import { ArchiveIcon, FolderOpenIcon, MoreHorizontalIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ProjectDTO, ProjectResponse, ProjectsResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { href, navigate } from '../router';
import { EmptyState, ErrorText, PageHeader, TableSkeleton } from '@/components/page';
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
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDateTime, formatRelative } from '@/lib/format';
import { isInstalled } from '@/lib/install';
import { useLive } from '@/lib/live';
import { hasNews } from '@/lib/seen';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** Create and rename share one dialog: a single name field. */
type NameDialog = { mode: 'create' } | { mode: 'rename'; project: ProjectDTO };

export function Projects() {
  const [projects, setProjects] = useState<ProjectDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nameDialog, setNameDialog] = useState<NameDialog | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [toArchive, setToArchive] = useState<ProjectDTO | null>(null);

  const load = () =>
    api<ProjectsResponse>('GET', '/projects')
      .then((d) => setProjects(d.projects))
      .catch(() => setError('Could not load projects'));

  useEffect(() => {
    void load();
  }, []);
  useLive(async () => {
    const d = await api<ProjectsResponse>('GET', '/projects');
    return () => {
      if (projects === null) setError(null);
      setProjects(d.projects);
    };
  });

  const openDialog = (dialog: NameDialog) => {
    setName(dialog.mode === 'rename' ? dialog.project.name : '');
    setDialogError(null);
    setNameDialog(dialog);
  };

  const submitName = async (e: FormEvent) => {
    e.preventDefault();
    if (!nameDialog) return;
    const next = name.trim();
    if (!next) return;
    setSaving(true);
    setDialogError(null);
    try {
      if (nameDialog.mode === 'create') {
        const { project } = await api<ProjectResponse>('POST', '/projects', { name: next });
        setNameDialog(null);
        navigate(`/projects/${project.id}`);
      } else {
        if (next !== nameDialog.project.name) await api('PATCH', `/projects/${nameDialog.project.id}`, { name: next });
        setNameDialog(null);
        await load();
        toast.success('Project renamed');
      }
    } catch (err) {
      setDialogError(err instanceof RequestError ? err.message : 'Could not save the project');
    } finally {
      setSaving(false);
    }
  };

  const archive = async (project: ProjectDTO) => {
    setToArchive(null);
    try {
      await api('PATCH', `/projects/${project.id}`, { archived: true });
      toast.success(`${project.name} archived`);
    } catch {
      setError('Could not archive');
    }
    await load();
  };

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title="Projects"
        description="One project per website. Each has its own staging hosts, review links and comments."
        action={
          <Button onClick={() => openDialog({ mode: 'create' })}>
            <PlusIcon data-icon="inline-start" />
            New project
          </Button>
        }
      />
      {error && <ErrorText>{error}</ErrorText>}
      {projects === null ? (
        !error && <TableSkeleton />
      ) : projects.length === 0 ? (
        <EmptyState icon={<FolderOpenIcon />} title="No projects yet">
          Create a project, add its staging host and paste one script tag into the site.
        </EmptyState>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Name</TableHead>
                <TableHead>Staging hosts</TableHead>
                <TableHead>Widget</TableHead>
                <TableHead>Last activity</TableHead>
                <TableHead className="text-right">Open comments</TableHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((p) => (
                <TableRow key={p.id} className={p.archivedAt ? 'text-muted-foreground' : undefined}>
                  <TableCell className="pl-4 font-medium">
                    <a
                      href={href(`/projects/${p.id}`)}
                      className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(`/projects/${p.id}`);
                      }}
                    >
                      {p.name}
                    </a>
                    {!p.archivedAt && hasNews(p) && (
                      <Badge variant="outline" className="ml-2">
                        <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                        New
                      </Badge>
                    )}
                    {p.archivedAt && (
                      <Badge variant="secondary" className="ml-2">
                        Archived
                      </Badge>
                    )}
                    {p.role === 'member' && (
                      <Badge variant="secondary" className="ml-2 font-normal" title="You were invited to this project">
                        Shared by {p.ownerName}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {p.allowedHosts.length === 0 ? (
                      'None'
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {p.allowedHosts.map((h) => (
                          <Badge key={h} variant="outline" className="font-mono font-normal">
                            {h}
                          </Badge>
                        ))}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground" title={p.widgetSeenAt ? `Last seen ${formatDateTime(p.widgetSeenAt)}` : undefined}>
                    {isInstalled(p) ? 'Installed' : 'Not installed'}
                  </TableCell>
                  <TableCell className="text-muted-foreground" title={p.lastCommentAt ? formatDateTime(p.lastCommentAt) : undefined}>
                    {p.lastCommentAt ? formatRelative(p.lastCommentAt) : 'No comments yet'}
                  </TableCell>
                  <TableCell className={`text-right tabular-nums ${p.openComments > 0 ? 'font-medium' : 'text-muted-foreground'}`}>
                    {p.openComments}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    {p.role === 'owner' && (
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Actions for ${p.name}`} />}>
                          <MoreHorizontalIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openDialog({ mode: 'rename', project: p })}>
                            <PencilIcon />
                            Rename
                          </DropdownMenuItem>
                          {!p.archivedAt && (
                            <DropdownMenuItem variant="destructive" onClick={() => setToArchive(p)}>
                              <ArchiveIcon />
                              Archive
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={nameDialog !== null} onOpenChange={(open) => !open && setNameDialog(null)}>
        <DialogContent>
          <form onSubmit={submitName} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{nameDialog?.mode === 'rename' ? 'Rename project' : 'New project'}</DialogTitle>
              <DialogDescription>
                {nameDialog?.mode === 'rename' ? 'Only the name changes. Links and comments stay.' : 'Usually the name of the website or the client.'}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="project-name">Project name</Label>
              <Input
                id="project-name"
                required
                maxLength={120}
                placeholder="Acme website"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
              {dialogError && <ErrorText>{dialogError}</ErrorText>}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNameDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {nameDialog?.mode === 'rename' ? 'Save' : 'Create project'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={toArchive !== null} onOpenChange={(open) => !open && setToArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {toArchive?.name}?</AlertDialogTitle>
            <AlertDialogDescription>The widget stops loading on its staging hosts.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => toArchive && archive(toArchive)}>
              Archive project
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
