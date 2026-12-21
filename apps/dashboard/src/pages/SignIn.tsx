import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeftIcon, Loader2Icon, SparklesIcon } from 'lucide-react';
import { BRAND } from '@stagepin/shared/brand';
import type { PasswordLoginResponse } from '@stagepin/shared/schemas';
import { api, RequestError, setSession } from '../api';
import { navigate } from '../router';
import { AppLink, AuthShell, GoogleButton, OrDivider, useProviders } from '@/components/auth-parts';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { Label } from '@/components/ui/label';

type Step = { name: 'email' } | { name: 'code'; email: string } | { name: 'password' };

const ERRORS: Record<string, string> = {
  link_invalid: 'That sign-in link was already used or has expired. Enter your email to get a new code.',
  google_failed: 'Google sign-in did not finish. Try again, or use your email.',
  google_off: 'Google sign-in is not available right now. Use your email instead.',
};

/** Seconds before the same email can ask for another code. */
const RESEND_AFTER = 30;

/** Stores the session and opens the app on the target page. */
function enter(session: string, next: string | undefined) {
  setSession(session);
  // The app loads the signed-in user once on start, so reload on the target page.
  navigate(next ?? '/', true);
  location.reload();
}

const linkClass = 'font-medium text-primary underline-offset-4 hover:underline';

/** Asks the API to email a code (and a link) to this address. */
async function sendCode(email: string, next: string | undefined) {
  await api('POST', '/auth/magic-link', next ? { email, next } : { email });
}

function sendError(err: unknown) {
  return err instanceof RequestError && err.code === 'rate_limited' ? err.message : 'Could not send the code. Try again.';
}

function EmailStep({
  next,
  initial,
  error: startError,
  passwordOn,
  onSent,
  onPassword,
}: {
  next: string | undefined;
  initial: string;
  error: string | undefined;
  passwordOn: boolean;
  onSent: (email: string) => void;
  onPassword: () => void;
}) {
  const [email, setEmail] = useState(initial);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(startError ?? null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      await sendCode(email.trim(), next);
      onSent(email.trim());
    } catch (err) {
      setError(sendError(err));
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="auth-email" className="sr-only">
          Email
        </Label>
        <Input
          id="auth-email"
          type="email"
          required
          autoComplete="email"
          placeholder="name@company.com"
          className="h-11 text-base md:text-base"
          value={email}
          aria-invalid={error ? true : undefined}
          onChange={(e) => setEmail(e.target.value)}
        />
        {error && <ErrorText>{error}</ErrorText>}
      </div>
      <Button type="submit" size="lg" className="h-11 text-base" disabled={sending}>
        {sending && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Continue
      </Button>
      <div className="flex gap-3 rounded-lg border bg-muted/50 p-4 text-sm text-pretty">
        <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          We'll email you a 6-digit code to sign in with.
          {passwordOn && (
            <>
              {' '}
              Have a password?{' '}
              <button type="button" className={`${linkClass} inline text-left`} onClick={onPassword}>
                Sign in with it instead.
              </button>
            </>
          )}
        </p>
      </div>
    </form>
  );
}

function CodeStep({ email, next, onBack }: { email: string; next: string | undefined; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(RESEND_AFTER);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const check = async (value: string) => {
    if (value.length !== 6 || checking) return;
    setChecking(true);
    setError(null);
    try {
      const { session } = await api<PasswordLoginResponse>('POST', '/auth/code', { email, code: value });
      enter(session, next);
    } catch (err) {
      setError(
        err instanceof RequestError && err.code === 'unauthorized'
          ? 'That code is wrong or has expired. Check the latest email or send a new code.'
          : 'Could not check the code. Try again.',
      );
      setCode('');
      setChecking(false);
    }
  };

  const resend = async () => {
    setError(null);
    setResent(false);
    try {
      await sendCode(email, next);
      setResent(true);
      setWait(RESEND_AFTER);
    } catch (err) {
      setError(sendError(err));
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void check(code);
      }}
    >
      <div className="flex flex-col items-center gap-2">
        <Label htmlFor="auth-code" className="sr-only">
          Sign-in code
        </Label>
        <InputOTP
          id="auth-code"
          maxLength={6}
          pattern="^[0-9]*$"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          disabled={checking}
          value={code}
          aria-invalid={error ? true : undefined}
          onChange={setCode}
          onComplete={(value: string) => void check(value)}
        >
          <InputOTPGroup>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <InputOTPSlot key={i} index={i} aria-invalid={error ? true : undefined} className="size-11 text-lg sm:size-12" />
            ))}
          </InputOTPGroup>
        </InputOTP>
        {error && <ErrorText>{error}</ErrorText>}
        {resent && !error && (
          <p className="text-sm text-muted-foreground" role="status">
            We sent a new code.
          </p>
        )}
      </div>
      <Button type="submit" size="lg" className="h-11 text-base" disabled={checking || code.length !== 6}>
        {checking && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Continue
      </Button>
      <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
        <p className="text-center text-balance">
          Didn't get it? Check your spam folder.{' '}
          {wait > 0 ? (
            <span className="tabular-nums">Send again in {wait}s</span>
          ) : (
            <button type="button" className={linkClass} onClick={resend}>
              Send a new code
            </button>
          )}
        </p>
        <button type="button" className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline" onClick={onBack}>
          <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
          Use a different email
        </button>
      </div>
    </form>
  );
}

/** Email + password form for the shared test login. */
function PasswordStep({ next, onBack }: { next: string | undefined; onBack: () => void }) {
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
      enter(session, next);
    } catch (err) {
      setError(
        err instanceof RequestError && (err.code === 'rate_limited' || err.code === 'unauthorized')
          ? err.message
          : 'Could not sign in. Try again.',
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
          placeholder="name@company.com"
          className="h-11 text-base md:text-base"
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
          className="h-11 text-base md:text-base"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <Button type="submit" size="lg" className="h-11 text-base" disabled={sending}>
        {sending && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Sign in
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
      <button type="button" className={`${linkClass} self-center text-sm`} onClick={onBack}>
        Get a code by email instead
      </button>
    </form>
  );
}

/** "By signing in…" under the card, with the legal pages. */
function Agreement() {
  return (
    <p>
      By signing in, you agree to our{' '}
      <AppLink to="/terms" className="underline underline-offset-4 hover:text-foreground">
        Terms of service
      </AppLink>{' '}
      and{' '}
      <AppLink to="/privacy" className="underline underline-offset-4 hover:text-foreground">
        Privacy policy
      </AppLink>
      .
    </p>
  );
}

/**
 * One page for signing in and signing up: the first verified sign-in (Google or the
 * emailed code or link) creates the account and its workspace.
 */
export function SignIn({ next }: { next?: string }) {
  const providers = useProviders();
  const errorCode = new URLSearchParams(location.search).get('error');
  const errorText = errorCode ? ERRORS[errorCode] : undefined;
  const [step, setStep] = useState<Step>({ name: 'email' });
  const lastEmail = useRef('');

  if (step.name === 'code') {
    return (
      <AuthShell
        title="Check your email"
        description={
          <>
            We sent a 6-digit code to <span className="font-medium break-all text-foreground">{step.email}</span>. Enter it
            below, or open the link in the email.
          </>
        }
        note={<Agreement />}
      >
        <CodeStep email={step.email} next={next} onBack={() => setStep({ name: 'email' })} />
      </AuthShell>
    );
  }

  if (step.name === 'password') {
    return (
      <AuthShell title={`Sign in to ${BRAND.name}`} description="Use the email and password you were given." note={<Agreement />}>
        <PasswordStep next={next} onBack={() => setStep({ name: 'email' })} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title={`Sign in to ${BRAND.name}`} description="New here? Signing in creates your account." note={<Agreement />}>
      {errorText && errorCode !== 'link_invalid' && <ErrorText>{errorText}</ErrorText>}
      {providers?.google && (
        <>
          <GoogleButton next={next} />
          <OrDivider />
        </>
      )}
      <EmailStep
        next={next}
        initial={lastEmail.current}
        error={errorCode === 'link_invalid' ? errorText : undefined}
        passwordOn={Boolean(providers?.password)}
        onSent={(email) => {
          lastEmail.current = email;
          setStep({ name: 'code', email });
        }}
        onPassword={() => setStep({ name: 'password' })}
      />
    </AuthShell>
  );
}
