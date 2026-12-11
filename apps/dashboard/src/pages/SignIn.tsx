import { useState, type FormEvent } from 'react';
import { Loader2Icon, MailCheckIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import { api, RequestError } from '../api';
import { Logo } from '@/components/logo';
import { ErrorText } from '@/components/page';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function SignIn({ next }: { next?: string }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const linkInvalid = new URLSearchParams(location.search).get('error') === 'link_invalid';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('sending');
    setError(null);
    try {
      await api('POST', '/auth/magic-link', next ? { email, next } : { email });
      setState('sent');
    } catch (err) {
      setError(err instanceof RequestError && err.code === 'rate_limited' ? err.message : 'Could not send the link');
      setState('idle');
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-muted/40 p-4">
      <Logo />
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>Sign in to {BRAND.name}</h1>
          </CardTitle>
          <CardDescription>We email you a link. No password needed.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {linkInvalid && state !== 'sent' && <ErrorText>That sign-in link is invalid or expired. Request a new one.</ErrorText>}
          {state === 'sent' ? (
            <Alert>
              <MailCheckIcon />
              <AlertTitle>Check your email</AlertTitle>
              <AlertDescription>
                We sent you a sign-in link. It works once and expires in 15 minutes.
              </AlertDescription>
            </Alert>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="signin-email">Email</Label>
                <Input
                  id="signin-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <Button type="submit" size="lg" disabled={state === 'sending'}>
                {state === 'sending' && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
                Send sign-in link
              </Button>
              {error && <ErrorText>{error}</ErrorText>}
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
