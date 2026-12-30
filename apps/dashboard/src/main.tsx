import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RotateCwIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import { NextPathSchema, type MeResponse } from '@stagepin/shared/schemas';
import { api, onSessionLost, RequestError, setSession } from './api';
import { currentPath, navigate, usePath } from './router';
import { AllowAgent } from './pages/AllowAgent';
import { ApprovePlan } from './pages/ApprovePlan';
import { AuthConfirm } from './pages/AuthConfirm';
import { AuthCallback, takeSessionFromFragment } from './pages/AuthCallback';
import { SignIn } from './pages/SignIn';
import { NotFoundPage, PrivacyPage, TermsPage } from './pages/Legal';
import { SettingsPage } from './pages/Account';
import { ArchivePage } from './pages/Archive';
import { PlanPage } from './pages/Plan';
import { SitesPage } from './pages/Sites';
import { ProjectPage } from './pages/Project';
import { WidgetAuth } from './pages/WidgetAuth';
import { ConfirmInvite } from './pages/ConfirmInvite';
import { InvitePage } from './pages/Invite';
import { OpenLink } from './pages/OpenLink';
import { OAuthCallback } from './pages/OAuthCallback';
import { AuthShell } from '@/components/auth-parts';
import { AppSidebar, type Place, type SiteTab } from '@/components/app-sidebar';
import { Logo } from '@/components/logo';
import { forgetPreviews } from '@/components/site-preview';
import { Button } from '@/components/ui/button';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MeContext } from '@/lib/me';
import { SitesProvider } from '@/lib/sites';
import './styles.css';

type MeState =
  | { status: 'loading' }
  /** The API did not answer, so it is not known who is signed in. */
  | { status: 'failed' }
  | { status: 'signed-out'; ended?: boolean }
  | { status: 'signed-in'; me: MeResponse };

const SITE_PATH = /^\/projects\/([^/]+)(?:\/(comments|team|install|notifications|settings|links))?$/;
const MAIN_PAGES = ['archive', 'plan', 'settings'] as const;
const PAGE_TITLES = { sites: 'Sites', archive: 'Archive', plan: 'Plan', settings: 'Settings', missing: 'Page not found' };
/** Pages outside the app shell that have a title of their own. */
const OWN_TITLES: Record<string, string> = { '/terms': 'Terms of service', '/privacy': 'Privacy policy' };
/** Addresses that open the sites. The sign-in pages land there once signed in. */
const SITES_PATHS = ['/', '/projects', '/sign-in', '/sign-up'];

/** Which page an address opens. `/links` is the comments with Share open; so is `/team`, a page of its own once. */
function placeOf(path: string): Place {
  const site = path.match(SITE_PATH);
  if (site?.[1]) return { page: 'site', id: site[1], tab: !site[2] || site[2] === 'links' || site[2] === 'team' ? 'comments' : (site[2] as SiteTab) };
  if (SITES_PATHS.includes(path.replace(/\/$/, '') || '/')) return { page: 'sites' };
  if (path === '/billing') return { page: 'plan' }; // its address before there were plans
  return { page: MAIN_PAGES.find((page) => path === `/${page}`) ?? 'missing' };
}

/** The sidebar remembers in its cookie whether it was folded. */
const sidebarOpen = () => !document.cookie.includes('sidebar_state=false');

function App() {
  const path = usePath();
  const [me, setMe] = useState<MeState>({ status: 'loading' });

  const loadMe = () => {
    setMe({ status: 'loading' });
    // Arriving from a magic link: store the session from the fragment first.
    takeSessionFromFragment();
    api<MeResponse>('GET', '/auth/me')
      .then((data) => setMe({ status: 'signed-in', me: data }))
      .catch((err) => {
        // A lost session has been reported by now, see onSessionLost.
        if (err instanceof RequestError && err.status === 401) setMe((now) => (now.status === 'signed-out' ? now : { status: 'signed-out' }));
        else setMe({ status: 'failed' });
      });
  };
  useEffect(() => {
    onSessionLost(() => {
      forgetPreviews();
      setMe({ status: 'signed-out', ended: true });
    });
    loadMe();
  }, []);

  const place = placeOf(path);
  // An open site puts its own name there.
  useEffect(() => {
    const own = OWN_TITLES[path];
    const inApp = !own && path !== '/widget-auth' && path !== '/approve-plan' && path !== '/confirm-invite' && !path.startsWith('/invite/') && !path.startsWith('/connect-agent/');
    document.title = own
      ? `${own} · ${BRAND.name}`
      : me.status !== 'signed-in' || !inApp || place.page === 'site'
        ? BRAND.name
        : `${PAGE_TITLES[place.page]} · ${BRAND.name}`;
  }, [me.status, place.page, path]);

  // Signed-in users who open the sign-in or sign-up page go to their sites.
  useEffect(() => {
    if (me.status === 'signed-in' && (path === '/sign-in' || path === '/sign-up')) navigate('/', true);
  }, [me.status, path]);

  // The link in a sign-in email, whoever is signed in here now.
  if (path === '/auth/confirm') return <AuthConfirm />;
  // The link in a request for Unlimited, signed in or not.
  if (path === '/approve-plan') return <ApprovePlan />;
  if (me.status === 'loading' || path === '/auth/callback') return <AuthCallback loading={me.status === 'loading'} />;

  // The legal pages are open to everyone, signed in or not.
  if (path === '/terms') return <TermsPage />;
  if (path === '/privacy') return <PrivacyPage />;
  if (me.status === 'failed') {
    return (
      <AuthShell title={`${BRAND.name} did not open`} description="Check your connection and try again.">
        <Button size="lg" className="h-11 text-base" onClick={loadMe}>
          <RotateCwIcon data-icon="inline-start" />
          Try again
        </Button>
      </AuthShell>
    );
  }
  if (path === '/widget-auth' || path === '/confirm-invite') {
    // Small windows opened by the widget on the site.
    const Popup = path === '/widget-auth' ? WidgetAuth : ConfirmInvite;
    return (
      <Popup
        email={me.status === 'signed-in' ? me.me.user.email : null}
        onSignOut={async () => {
          await api('POST', '/auth/logout').catch(() => {});
          setSession(null);
          setMe({ status: 'signed-out' });
        }}
      />
    );
  }
  const agentSite = path.match(/^\/connect-agent\/([A-Za-z0-9-]+)$/)?.[1];
  if (agentSite) {
    return (
      <AllowAgent
        key={me.status}
        siteId={agentSite}
        email={me.status === 'signed-in' ? me.me.user.email : null}
        onSignOut={async () => {
          await api('POST', '/auth/logout').catch(() => {});
          setSession(null);
          forgetPreviews();
          setMe({ status: 'signed-out' });
        }}
      />
    );
  }
  const invite = path.match(/^\/invite\/([A-Za-z0-9_-]+)$/)?.[1];
  if (invite) {
    return (
      <InvitePage
        key={me.status}
        token={invite}
        signedIn={me.status === 'signed-in'}
        onSignOut={async () => {
          await api('POST', '/auth/logout').catch(() => {});
          setSession(null);
          forgetPreviews();
          setMe({ status: 'signed-out' });
        }}
      />
    );
  }
  if (me.status === 'signed-out') {
    // Back to where they came from, such as an invite link, or to the page that is open here.
    const here = path === '/sign-in' || path === '/sign-up' ? new URLSearchParams(location.search).get('next') : path + location.search;
    const next = NextPathSchema.safeParse(here);
    return <SignIn {...(next.success ? { next: next.data } : {})} ended={me.ended ?? false} />;
  }

  // Back from a service's consent screen, with the answer in the address.
  if (path === '/slack/callback') return <OAuthCallback service="slack" />;
  if (path === '/vimeo/callback') return <OAuthCallback service="vimeo" />;

  const signOut = async () => {
    await api('POST', '/auth/logout').catch(() => {});
    setSession(null);
    forgetPreviews();
    setMe({ status: 'signed-out' });
    navigate('/');
  };

  return (
    <MeContext value={me.me}>
      <SitesProvider live={place.page !== 'site'}>
        <SidebarProvider defaultOpen={sidebarOpen()}>
          <a
            href="#content"
            className="sr-only z-50 rounded-lg bg-background px-3 py-2 text-sm font-medium shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          >
            Skip to content
          </a>
          <AppSidebar place={place} onSignOut={signOut} />
          <SidebarInset id="content" tabIndex={-1} className="min-w-0 outline-none">
            <div className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur md:hidden">
              <SidebarTrigger size="icon-lg" />
              <Logo />
            </div>
            <div className="mx-auto w-full max-w-[100rem] px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
              {place.page === 'site' ? (
                <ProjectPage key={place.id} id={place.id} tab={place.tab} share={/\/(links|team)$/.test(path)} />
              ) : place.page === 'archive' ? (
                <ArchivePage />
              ) : place.page === 'plan' ? (
                <PlanPage />
              ) : place.page === 'settings' ? (
                <SettingsPage me={me.me} onSaved={(updated) => setMe({ status: 'signed-in', me: updated })} onSignOut={signOut} />
              ) : place.page === 'missing' ? (
                <NotFoundPage />
              ) : (
                <SitesPage />
              )}
            </div>
          </SidebarInset>
        </SidebarProvider>
      </SitesProvider>
    </MeContext>
  );
}

// The site's link is for everyone, so it skips the app: people wait here only until the site opens.
const linkToken = currentPath() === '/' ? new URLSearchParams(location.search).get('review') : null;

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <TooltipProvider>
        {linkToken ? <OpenLink reviewToken={linkToken} /> : <App />}
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </StrictMode>,
  );
}
