import { useState, type FormEvent } from 'react';
import { Loader2Icon, MailCheckIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import type { PasswordLoginResponse } from '@stagepin/shared/schemas';
import { api, RequestError, setSession } from '../api';
import { navigate } from '../router';
import { AuthShell, AuthSwitch, GoogleButton, OrDivider, useProviders } from '@/components/auth-parts';
import { ErrorText } from '@/components/page';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/** Email + password form for the shared test login. */
function PasswordForm({ next }: { next?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const { session } = await api<PasswordLoginResponse>('POST', '/auth/password', { email, password });
      setSession(session);
      // The app loads the signed-in user once on start, so reload on the target page.
      navigate(next ?? '/', true);
      location.reload();
    } catch (err) {
      setError(
        err instanceof RequestError && (err.code === 'rate_limited' || err.code === 'unauthorized')
          ? err.message
          : 'Could not sign in',
      );
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="signin-password-email">Email</Label>
        <Input
          id="signin-password-email"
          type="email"
          required
          autoComplete="username"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="signin-password">Password</Label>
        <Input
          id="signin-password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <Button type="submit" size="lg" disabled={sending}>
        {sending && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Sign in
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
}

/** Email field that sends a magic link. Used for both signing in and signing up. */
export function EmailLinkForm({
  next,
  inputId,
  submitLabel,
  sentText,
}: {
  next?: string | undefined;
  inputId: string;
  submitLabel: string;
  sentText: string;
}) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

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

  if (state === 'sent') {
    return (
      <Alert>
        <MailCheckIcon />
        <AlertTitle>Check your email</AlertTitle>
        <AlertDescription>{sentText}</AlertDescription>
      </Alert>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={inputId}>Email</Label>
        <Input
          id={inputId}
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
        {submitLabel}
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </form>
  );
}

const ERRORS: Record<string, string> = {
  link_invalid: 'That sign-in link is invalid or expired. Request a new one.',
  google_failed: 'Google sign-in did not finish. Try again.',
  google_off: 'Google sign-in is not available yet.',
};

export function SignIn({ next }: { next?: string }) {
  const providers = useProviders();
  const errorCode = new URLSearchParams(location.search).get('error');
  const linkInvalid = errorCode === 'link_invalid';
  const errorText = errorCode ? ERRORS[errorCode] : undefined;

  return (
    <AuthShell
      title={`Sign in to ${BRAND.name}`}
      description="Continue with Google, use the team password, or get a sign-in link by email."
      footer={<AuthSwitch question={`New to ${BRAND.name}?`} label="Create an account" to="/sign-up" />}
    >
      {errorText && !linkInvalid && <ErrorText>{errorText}</ErrorText>}
      {providers?.google && (
        <>
          <GoogleButton next={next} />
          <OrDivider />
        </>
      )}
      <Tabs defaultValue={linkInvalid ? 'link' : 'password'} className="flex flex-col gap-4">
        <TabsList className="w-full">
          <TabsTrigger value="password">Password</TabsTrigger>
          <TabsTrigger value="link">Email link</TabsTrigger>
        </TabsList>
        <TabsContent value="password">
          <PasswordForm {...(next ? { next } : {})} />
        </TabsContent>
        <TabsContent value="link" className="flex flex-col gap-4">
          {linkInvalid && <ErrorText>{errorText}</ErrorText>}
          <EmailLinkForm
            next={next}
            inputId="signin-email"
            submitLabel="Send sign-in link"
            sentText="We sent you a sign-in link. It works once and expires in 15 minutes."
          />
        </TabsContent>
      </Tabs>
    </AuthShell>
  );
}
