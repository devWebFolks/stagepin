import { BRAND } from '@stagepin/shared/brand';
import {
  ArchiveIcon,
  ArrowLeftIcon,
  BellIcon,
  ChevronsUpDownIcon,
  CodeIcon,
  GaugeIcon,
  LayoutGridIcon,
  LogOutIcon,
  MessageSquareIcon,
  SettingsIcon,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { canManage } from '@stagepin/shared/roles';
import type { ProjectDTO } from '@stagepin/shared/schemas';
import { navigate } from '../router';
import { AppLink } from '@/components/app-link';
import { Logo } from '@/components/logo';
import { PersonAvatar } from '@/components/person-avatar';
import { SitePreview } from '@/components/site-preview';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { Skeleton } from '@/components/ui/skeleton';
import { isInstalled } from '@/lib/install';
import { memberName, useMe } from '@/lib/me';
import { useSites } from '@/lib/sites';
import { cn } from '@/lib/utils';

export type SiteTab = 'comments' | 'install' | 'notifications' | 'settings';
export type Place = { page: 'sites' | 'archive' | 'plan' | 'settings' | 'missing' } | { page: 'site'; id: string; tab: SiteTab };

/** The address of a section of a site. Comments are the site's own address, as links in mails and Slack have it. */
export const sitePath = (id: string, tab: SiteTab = 'comments') => (tab === 'comments' ? `/projects/${id}` : `/projects/${id}/${tab}`);

/** Everything is reached from here: the main pages, or the sections of the site that is open. */
export function AppSidebar({ place, onSignOut }: { place: Place; onSignOut: () => void }) {
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 flex-row items-center justify-between px-4 group-data-[collapsible=icon]:h-auto group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:px-2 group-data-[collapsible=icon]:pt-4">
        <HomeLink />
        <SidebarTrigger className="hidden text-muted-foreground md:inline-flex" />
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={place.page === 'site' ? 'Site' : 'Main'}>
          {place.page === 'site' ? <SiteNav id={place.id} tab={place.tab} /> : <MainNav page={place.page} />}
        </nav>
      </SidebarContent>
      <SidebarFooter className="border-t">
        <AccountMenu onSignOut={onSignOut} />
      </SidebarFooter>
    </Sidebar>
  );
}

function HomeLink() {
  const { setOpenMobile } = useSidebar();
  return (
    <AppLink
      to="/projects"
      aria-label={`${BRAND.name}, all sites`}
      className="flex rounded-md text-base text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 group-data-[collapsible=icon]:[&_span>span]:hidden"
      onClick={() => setOpenMobile(false)}
    >
      <Logo />
    </AppLink>
  );
}

type ItemProps = { to: string; icon: LucideIcon; label: string; active: boolean; badge?: { text: string; hint: string; /** Something unread: red, as everywhere. */ unread?: boolean } | undefined };

function Item({ to, icon: Icon, label, active, badge }: ItemProps) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="nav"
        isActive={active}
        tooltip={label}
        render={<AppLink to={to} aria-current={active ? 'page' : undefined} onClick={() => setOpenMobile(false)} />}
      >
        <Icon />
        <span>{label}</span>
      </SidebarMenuButton>
      {badge && (
        <SidebarMenuBadge
          className={cn(
            'right-2 peer-data-[size=nav]/menu-button:top-2',
            badge.unread && 'rounded-full bg-unread px-1.5 text-white peer-hover/menu-button:text-white peer-data-active/menu-button:text-white',
          )}
          title={badge.hint}
        >
          {badge.text}
          <span className="sr-only"> {badge.hint}</span>
        </SidebarMenuBadge>
      )}
      {/* With only the icons left, the number has no room. */}
      {badge?.unread && <span className="pointer-events-none absolute top-1 right-1 hidden size-2 rounded-full bg-unread group-data-[collapsible=icon]:block" aria-hidden="true" />}
    </SidebarMenuItem>
  );
}

function MainNav({ page }: { page: Exclude<Place['page'], 'site'> }) {
  const { sites } = useSites();
  const active = sites?.filter((s) => !s.archivedAt) ?? [];
  const news = active.filter((s) => s.unread).length;
  return (
    <SidebarGroup>
      <SidebarMenu className="gap-1">
        <Item
          to="/projects"
          icon={LayoutGridIcon}
          label="Sites"
          active={page === 'sites'}
          badge={news > 0 ? { text: String(news), hint: 'with unread comments', unread: true } : undefined}
        />
        <Item to="/archive" icon={ArchiveIcon} label="Archive" active={page === 'archive'} />
        <Item to="/plan" icon={GaugeIcon} label="Plan" active={page === 'plan'} />
        <Item to="/settings" icon={SettingsIcon} label="Settings" active={page === 'settings'} />
      </SidebarMenu>
    </SidebarGroup>
  );
}

function SiteNav({ id, tab }: { id: string; tab: SiteTab }) {
  const { sites } = useSites();
  const { setOpenMobile } = useSidebar();
  const site = sites?.find((s) => s.id === id);
  return (
    <>
      <SidebarGroup className="pb-0">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="All sites"
              className="text-muted-foreground"
              render={<AppLink to={site?.archivedAt ? '/archive' : '/projects'} onClick={() => setOpenMobile(false)} />}
            >
              <ArrowLeftIcon />
              <span>{site?.archivedAt ? 'Archive' : 'All sites'}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      <div className="flex items-center gap-3 px-4 pt-2 pb-3 group-data-[collapsible=icon]:hidden">
        {site ? <SiteBadge site={site} /> : <Skeleton className="h-9 w-full" />}
      </div>
      <SidebarGroup>
        <SidebarMenu className="gap-1">
          <Item
            to={sitePath(id)}
            icon={MessageSquareIcon}
            label="Comments"
            active={tab === 'comments'}
            badge={site?.unread ? { text: String(site.unread), hint: 'unread', unread: true } : undefined}
          />
        </SidebarMenu>
      </SidebarGroup>
      {/* Invited members work on comments; the setup is for the owner and those with full access. */}
      {site && canManage(site.role) && (
        <SidebarGroup>
          <SidebarGroupLabel>Setup</SidebarGroupLabel>
          <SidebarMenu className="gap-1">
            <Item
              to={sitePath(id, 'install')}
              icon={CodeIcon}
              label="Installation"
              active={tab === 'install'}
              badge={!site.archivedAt && !isInstalled(site) ? { text: 'To do', hint: 'add the widget to the site' } : undefined}
            />
            <Item to={sitePath(id, 'notifications')} icon={BellIcon} label="Notifications" active={tab === 'notifications'} />
            <Item to={sitePath(id, 'settings')} icon={SettingsIcon} label="Settings" active={tab === 'settings'} />
          </SidebarMenu>
        </SidebarGroup>
      )}
    </>
  );
}

function SiteBadge({ site }: { site: ProjectDTO }) {
  return (
    <>
      <SitePreview site={site} className="aspect-[1200/630] h-7 flex-none rounded-md ring-1 ring-border" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-foreground" title={site.name}>
          {site.name}
        </span>
        <span className="truncate text-xs text-muted-foreground">{site.allowedHosts[0] ?? 'No address'}</span>
      </span>
    </>
  );
}

function AccountMenu({ onSignOut }: { onSignOut: () => void }) {
  const me = useMe();
  const { isMobile, setOpenMobile } = useSidebar();
  if (!me) return null;
  const { email, avatarUrl } = me.user;
  const go = (to: string) => {
    setOpenMobile(false);
    navigate(to);
  };
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" aria-label={`Account, ${email}`} />}>
            <PersonAvatar name={me.user.displayName || email} src={avatarUrl} className="size-8" />
            <span className="flex min-w-0 flex-1 flex-col leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-medium text-foreground">{memberName(me)}</span>
              <span className="truncate text-xs text-muted-foreground">{email}</span>
            </span>
            <ChevronsUpDownIcon className="text-muted-foreground group-data-[collapsible=icon]:hidden" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side={isMobile ? 'top' : 'right'} align="end" className="min-w-48">
            <DropdownMenuItem onClick={() => go('/settings')}>
              <SettingsIcon />
              Settings
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => go('/plan')}>
              <GaugeIcon />
              Plan
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onSignOut}>
              <LogOutIcon />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
