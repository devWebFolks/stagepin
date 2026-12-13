import { useEffect, useState } from 'react';
import { ArrowLeftIcon, ChevronDownIcon, ExternalLinkIcon, Share2Icon } from 'lucide-react';
import type { ProjectDTO, ProjectResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { href, navigate } from '../router';
import { Comments } from './project-comments';
import { FirstSteps, InstallStatus, useInstallWatch } from './project-install';
import { Settings } from './project-settings';
import { Sharing } from './project-sharing';
import { Team } from './project-team';
import { ErrorText, PageHeader, TableSkeleton } from '@/components/page';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { errorText } from '@/lib/errors';
import { isInstalled, siteUrl } from '@/lib/install';
import { memberName, useMe } from '@/lib/me';

export type Tab = 'comments' | 'team' | 'settings';

/** `share` opens the Share popover straight away, for the old Sharing tab's address. */
export function ProjectPage({ id, tab, share = false }: { id: string; tab: Tab; share?: boolean }) {
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(share);

  useEffect(() => {
    api<ProjectResponse>('GET', `/projects/${id}`)
      .then((d) => setProject(d.project))
      .catch((err) => setError(errorText(err, 'Could not load the project')));
  }, [id]);
  useInstallWatch(project, setProject);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!project) return <TableSkeleton rows={4} />;
  // Invited members work on comments; settings stay with the owner.
  const owner = project.role === 'owner';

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
            owner ? (
              <InstallStatus project={project} />
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <InstallStatus project={project} />
                <Badge variant="secondary">Shared by {project.ownerName}</Badge>
              </span>
            )
          }
          action={
            !project.archivedAt && (
              <div className="flex flex-wrap gap-2">
                <OpenSite hosts={project.allowedHosts} />
                <Popover open={shareOpen} onOpenChange={setShareOpen}>
                  <PopoverTrigger render={<Button />}>
                    <Share2Icon data-icon="inline-start" />
                    Share
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] gap-3 p-4">
                    <Sharing project={project} />
                  </PopoverContent>
                </Popover>
              </div>
            )
          }
        />
      </div>
      <Tabs value={tab} onValueChange={(value) => navigate(value === 'comments' ? `/projects/${id}` : `/projects/${id}/${value}`)}>
        <TabsList variant="line" className="w-full justify-start border-b pb-1">
          <TabsTrigger value="comments" className="flex-none px-3">
            Comments
          </TabsTrigger>
          <TabsTrigger value="team" className="flex-none px-3">
            Team
          </TabsTrigger>
          {owner && (
            <TabsTrigger value="settings" className="flex-none px-3">
              Settings
            </TabsTrigger>
          )}
        </TabsList>
      </Tabs>
      {tab === 'team' ? (
        <Team project={project} />
      ) : tab === 'settings' && owner ? (
        <Settings project={project} onChange={setProject} />
      ) : isInstalled(project) || project.archivedAt || !owner ? (
        <Comments project={project} onShare={() => setShareOpen(true)} />
      ) : (
        <FirstSteps project={project} onChange={setProject} onShare={() => setShareOpen(true)} />
      )}
    </section>
  );
}

/** Opens the staging site with the team's sign-in; a menu when the project has several hosts. */
function OpenSite({ hosts }: { hosts: string[] }) {
  const me = useMe();
  const name = me ? memberName(me) : undefined;
  const [first] = hosts;
  if (!first) return null;
  if (hosts.length === 1) {
    return (
      <a href={siteUrl(first, name)} target="_blank" rel="noopener" className={buttonVariants({ variant: 'outline' })}>
        Open site
        <ExternalLinkIcon data-icon="inline-end" />
      </a>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        Open site
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        {hosts.map((host) => (
          <DropdownMenuItem key={host} render={<a href={siteUrl(host, name)} target="_blank" rel="noopener" />}>
            <ExternalLinkIcon />
            {host}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
