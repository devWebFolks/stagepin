import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BRAND } from '@stagepin/shared/brand';
import type { MeResponse } from '@stagepin/shared/schemas';
import { api, RequestError, setSession } from './api';
import { href, navigate, usePath } from './router';
import { AuthCallback, takeSessionFromFragment } from './pages/AuthCallback';
import { SignIn } from './pages/SignIn';
import { Projects } from './pages/Projects';
import { ProjectPage, type Tab } from './pages/Project';
import { WidgetAuth } from './pages/WidgetAuth';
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

  if (me.status === 'loading' || path === '/auth/callback') return <AuthCallback loading={me.status === 'loading'} />;

  if (path === '/widget-auth') return <WidgetAuth signedIn={me.status === 'signed-in'} />;
  if (me.status === 'signed-out') return <SignIn />;

  const signOut = async () => {
    await api('POST', '/auth/logout').catch(() => {});
    setSession(null);
    setMe({ status: 'signed-out' });
    navigate('/');
  };

  const match = path.match(/^\/projects\/([^/]+)(?:\/(links|comments))?$/);
  return (
    <div className="shell">
      <header className="top">
        <a
          href={href('/projects')}
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            navigate('/projects');
          }}
        >
          {BRAND.name}
        </a>
        <span className="muted">{me.me.user.email}</span>
        <button type="button" className="link" onClick={signOut}>
          Sign out
        </button>
      </header>
      <main>
        {match?.[1] ? <ProjectPage id={match[1]} tab={(match[2] as Tab | undefined) ?? 'setup'} /> : <Projects />}
      </main>
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
