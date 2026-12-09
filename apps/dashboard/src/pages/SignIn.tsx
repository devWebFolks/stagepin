import { useState, type FormEvent } from 'react';
import { BRAND } from '@stagepin/shared/brand';
import { api, RequestError } from '../api';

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
    <div className="narrow">
      <h1>Sign in to {BRAND.name}</h1>
      {linkInvalid && <p className="error">That sign-in link is invalid or expired. Request a new one.</p>}
      {state === 'sent' ? (
        <p>Check your email for a sign-in link. It works once and expires in 15 minutes.</p>
      ) : (
        <form onSubmit={submit} className="stack">
          <label>
            Email
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button type="submit" className="primary" disabled={state === 'sending'}>
            Send sign-in link
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      )}
    </div>
  );
}
