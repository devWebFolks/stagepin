import { useEffect, useState, type ReactNode } from 'react';
import type { AuthProvidersResponse } from '@stagepin/shared/schemas';
import { api, API_URL } from '../api';
import { href, navigate } from '../router';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

/** Which sign-in methods the API has on. Null while loading or when the API is down. */
export function useProviders(): AuthProvidersResponse | null {
  const [providers, setProviders] = useState<AuthProvidersResponse | null>(null);
  useEffect(() => {
    api<AuthProvidersResponse>('GET', '/auth/providers')
      .then(setProviders)
      .catch(() => setProviders(null));
  }, []);
  return providers;
}

/** Google's multicolour "G". Brand colours are required by Google's sign-in guidelines. */
function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" data-icon="inline-start">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Full-page navigation to the API, which sends the browser on to Google. */
export function GoogleButton({ next }: { next?: string | undefined }) {
  const [busy, setBusy] = useState(false);
  const start = () => {
    setBusy(true);
    const url = new URL(`${API_URL}/v1/auth/google`);
    if (next) url.searchParams.set('next', next);
    location.assign(url.toString());
  };
  return (
    <Button type="button" variant="outline" size="lg" className="h-10 w-full text-sm" disabled={busy} onClick={start}>
      <GoogleIcon />
      Continue with Google
    </Button>
  );
}

/** "or" between the Google button and the email form. */
export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground uppercase">
      <Separator className="flex-1" />
      or
      <Separator className="flex-1" />
    </div>
  );
}

/** A link to another page of the dashboard, without reloading it. */
export function AppLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={href(to)}
      className={className ?? 'font-medium text-foreground underline underline-offset-4 hover:text-primary'}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

/** Centered card shared by the sign-in and invite pages. `note` sits under the card. */
export function AuthShell({
  title,
  description,
  footer,
  note,
  logo = <Logo />,
  children,
}: {
  title: string;
  description: ReactNode;
  footer?: ReactNode;
  note?: ReactNode;
  logo?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-muted/40 px-4 py-10">
      {logo}
      <Card className="w-full max-w-[400px] gap-6 py-8">
        <CardHeader className="px-6 text-center sm:px-8">
          <CardTitle className="text-2xl font-semibold tracking-tight">
            <h1>{title}</h1>
          </CardTitle>
          <CardDescription className="text-base text-pretty">{description}</CardDescription>
        </CardHeader>
        {children && <CardContent className="flex flex-col gap-4 px-6 sm:px-8">{children}</CardContent>}
        {footer && <CardFooter className="px-6 sm:px-8">{footer}</CardFooter>}
      </Card>
      {note && <div className="max-w-[400px] text-center text-sm text-pretty text-muted-foreground">{note}</div>}
    </div>
  );
}
