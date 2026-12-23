import { describe, expect, it } from 'vitest';
import { call, DASHBOARD, dash, signIn } from './helpers';

// Shared test login (POST /auth/password). The local API sets the email and password in
// scripts/e2e-serve.mjs.

const EMAIL = 'team@example.com';
const PASSWORD = 'correct horse battery staple';

const login = (body: unknown, ip: string) => call('POST', '/auth/password', { origin: DASHBOARD, body, ip });

describe('password sign-in', () => {
  it('opens a session for the configured email, case-insensitive', async () => {
    const res = await login({ email: 'TEAM@example.com', password: PASSWORD }, '10.9.0.1');
    expect(res.status).toBe(200);
    expect(typeof res.body.session).toBe('string');
    const me = await dash('GET', '/auth/me', res.body.session);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(EMAIL);
  });

  it('lands in the same workspace as a magic-link sign-in for that email', async () => {
    const viaLink = await signIn(EMAIL, '203.0.113.81'); // own address, away from the shared per-IP limit
    const viaPassword = (await login({ email: EMAIL, password: PASSWORD }, '10.9.0.2')).body.session as string;
    const a = await dash('GET', '/auth/me', viaLink);
    const b = await dash('GET', '/auth/me', viaPassword);
    expect(b.body.workspace.id).toBe(a.body.workspace.id);
  });

  it('rejects a wrong password or another email', async () => {
    const wrong = await login({ email: EMAIL, password: 'nope' }, '10.9.0.3');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('unauthorized');
    const other = await login({ email: 'someone@example.com', password: PASSWORD }, '10.9.0.3');
    expect(other.status).toBe(401);
  });

  it('rate-limits failed attempts per IP', async () => {
    const ip = '10.9.0.4';
    for (let i = 0; i < 20; i++) expect((await login({ email: EMAIL, password: `bad-${i}` }, ip)).status).toBe(401);
    const blocked = await login({ email: EMAIL, password: PASSWORD }, ip);
    expect(blocked.status).toBe(429);
  });

  it('counts attempts sent at the same moment', async () => {
    const answers = await Promise.all(Array.from({ length: 60 }, (_, i) => login({ email: EMAIL, password: `burst-${i}` }, '10.9.0.6')));
    expect(answers.filter((r) => r.status === 401)).toHaveLength(20);
    expect(answers.filter((r) => r.status === 429)).toHaveLength(40);
  });

  it('is only open to the dashboard origin', async () => {
    const res = await call('POST', '/auth/password', {
      origin: 'http://evil.example',
      body: { email: EMAIL, password: PASSWORD },
      ip: '10.9.0.5',
    });
    expect(res.status).not.toBe(200);
  });
});
