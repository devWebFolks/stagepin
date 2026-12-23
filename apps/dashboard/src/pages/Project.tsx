import { useEffect, useState } from 'react';
import { ChevronDownIcon, ExternalLinkIcon, Share2Icon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import type { ProjectDTO, ProjectResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { Comments } from './project-comments';
import { FirstSteps, InstallStatus, useInstallWatch } from './project-install';
import { InstallSection, NotificationsSection, Settings } from './project-settings';
import { Sharing, useTeam } from './project-sharing';
import { Team } from './project-team';
import type { SiteTab } from '@/components/app-sidebar';
import { ErrorText, PageHeader, TableSkeleton } from '@/components/page';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { errorText } from '@/lib/errors';
import { isInstalled, siteUrl } from '@/lib/install';
import { useSites } from '@/lib/sites';
import { cn } from '@/lib/utils';

/** The page is named after its section; the site's own name is in the line under it. */
const SECTION_TITLES: Record<SiteTab, string> = {
  comments: 'Comments',
  team: 'Team',
  install: 'Installation',
  notifications: 'Notifications',
  settings: 'Settings',
};

/** One open site. Its sections are in the sidebar. `share` opens the Share dialog straight away. */
export function ProjectPage({ id, tab, share = false }: { id: string; tab: SiteTab; share?: boolean }) {
  const { sites, isFresh, put, setOpenComments } = useSites();
  // The list already knows the site, so it opens at once; a list from a while ago is checked.
  const [project, setProject] = useState<ProjectDTO | null>(() => sites?.find((s) => s.id === id) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(share);
  /** Someone is about to press Share: its list of people is loaded by the time the dialog is open. */
  const [shareNear, setShareNear] = useState(false);

  const change = (next: ProjectDTO) => {
    setProject(next);
    put(next);
  };
  useEffect(() => {
    // Whether the widget has started by now is worth asking at once.
    if (project && isInstalled(project) && isFresh()) return;
    api<ProjectResponse>('GET', `/projects/${id}`)
      .then((d) => change(d.project))
      .catch((err) => setError(errorText(err, 'Could not load the site')));
  }, [id]);
  useEffect(() => {
    if (project) document.title = `${project.name} · ${BRAND.name}`;
  }, [project?.name]);
  useInstallWatch(project, change);
  const team = useTeam(project, shareNear, shareOpen);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!project) return <TableSkeleton rows={4} />;
  // Invited members work on comments; the setup stays with the owner.
  const owner = project.role === 'owner';
  const section = owner || tab === 'team' ? tab : 'comments';
  // Comments use the whole width; the other sections are one column, and their header keeps to it.
  const wide = section === 'comments';

  return (
    <section className={cn('flex flex-col gap-6', !wide && 'max-w-3xl')}>
      <PageHeader
        title={SECTION_TITLES[section]}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="max-w-64 truncate font-medium text-foreground" title={project.name}>
              {project.name}
            </span>
            <InstallStatus project={project} />
            {!owner && <Badge variant="secondary">Shared by {project.ownerName}</Badge>}
          </span>
        }
        action={
          // Until the widget runs there is nothing to open or to share.
          !project.archivedAt &&
          isInstalled(project) && (
            <div className="flex flex-wrap gap-2">
              <OpenSite site={project} />
              <Dialog open={shareOpen} onOpenChange={setShareOpen}>
                {/* The main thing to do with comments is to ask for them. Elsewhere the section has its own main button. */}
                <DialogTrigger
                  render={<Button size="lg" variant={wide ? 'default' : 'outline'} />}
                  onPointerEnter={() => setShareNear(true)}
                  onFocus={() => setShareNear(true)}
                >
                  <Share2Icon data-icon="inline-start" />
                  Share
                </DialogTrigger>
                <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 sm:max-w-lg *:min-w-0">
                  <Sharing project={project} access={team} />
                </DialogContent>
              </Dialog>
            </div>
          )
        }
      />
      {section === 'team' ? (
        <Team project={project} />
      ) : section === 'install' ? (
        <InstallSection project={project} onChange={change} />
      ) : section === 'notifications' ? (
        <NotificationsSection project={project} />
      ) : section === 'settings' ? (
        <Settings project={project} onChange={change} />
      ) : isInstalled(project) || project.archivedAt || !owner ? (
        <Comments project={project} onShare={() => setShareOpen(true)} onOpenCount={(count) => setOpenComments(id, count)} />
      ) : (
        <FirstSteps project={project} onChange={change} />
      )}
    </section>
  );
}

/** Opens the staging site; a menu when the project has several hosts. */
function OpenSite({ site }: { site: ProjectDTO }) {
  const hosts = site.allowedHosts;
  if (hosts.length === 0) return null;
  if (hosts.length === 1) {
    return (
      <a href={siteUrl(site)} target="_blank" rel="noopener" className={buttonVariants({ variant: 'outline', size: 'lg' })}>
        Open site
        <ExternalLinkIcon data-icon="inline-end" />
      </a>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="lg" />}>
        Open site
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        {hosts.map((host) => (
          <DropdownMenuItem key={host} render={<a href={siteUrl(site, host)} target="_blank" rel="noopener" />}>
            <ExternalLinkIcon />
            {host}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
