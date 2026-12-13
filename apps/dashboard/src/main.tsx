import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LogOutIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import type { MeResponse } from '@stagepin/shared/schemas';
import { api, RequestError, setSession } from './api';
import { href, navigate, usePath } from './router';
import { AuthCallback, takeSessionFromFragment } from './pages/AuthCallback';
import { SignIn } from './pages/SignIn';
import { SignUp } from './pages/SignUp';
import { Projects } from './pages/Projects';
import { ProjectPage } from './pages/Project';
import { WidgetAuth } from './pages/WidgetAuth';
import { Logo } from '@/components/logo';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { initials } from '@/lib/format';
import './styles.css';

type MeState = { status: 'loading' } | { status: 'signed-out' } | { status: 'signed-in'; me: MeResponse };

function App() {
  const path = usePath();
  const [me, setMe] = useState<MeState>({ status: 'loading' });

  useEffect(() => {
    // Arriving from a magic link: store the session from the fragment first.
    takeSessionFromFragment();
    api<MeResponse>('GET', '/auth/me')
      .then((data) => setMe({ status: 'signed-in', me: data }))
      .catch((err) => {
        if (err instanceof RequestError && err.status === 401) setSession(null);
        setMe({ status: 'signed-out' });
      });
  }, []);

  useEffect(() => {
    document.title = BRAND.name;
  }, []);

  // Signed-in users who open the sign-in or sign-up page go to their projects.
  useEffect(() => {
    if (me.status === 'signed-in' && (path === '/sign-in' || path === '/sign-up')) navigate('/', true);
  }, [me.status, path]);

  if (me.status === 'loading' || path === '/auth/callback') return <AuthCallback loading={me.status === 'loading'} />;

  if (path === '/widget-auth') return <WidgetAuth signedIn={me.status === 'signed-in'} />;
  if (me.status === 'signed-out') return path === '/sign-up' ? <SignUp /> : <SignIn />;

  const signOut = async () => {
    await api('POST', '/auth/logout').catch(() => {});
    setSession(null);
    setMe({ status: 'signed-out' });
    navigate('/');
  };

  const email = me.me.user.email;
  const match = path.match(/^\/projects\/([^/]+)(?:\/(settings|links|comments))?$/);
  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a
            href={href('/projects')}
            className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            onClick={(e) => {
              e.preventDefault();
              navigate('/projects');
            }}
          >
            <Logo />
          </a>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" className="h-9 gap-2 px-1.5" aria-label={`Account, ${email}`} />}>
              <Avatar className="size-7">
                <AvatarFallback className="text-xs">{initials(email)}</AvatarFallback>
              </Avatar>
              <span className="hidden max-w-56 truncate text-sm font-normal text-muted-foreground sm:inline">{email}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="truncate">{email}</DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={signOut}>
                <LogOutIcon />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {match?.[1] ? (
          <ProjectPage key={match[1]} id={match[1]} tab={match[2] === 'settings' ? 'settings' : 'comments'} share={match[2] === 'links'} />
        ) : <Projects />}
      </main>
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <TooltipProvider>
        <App />
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </StrictMode>,
  );
}
