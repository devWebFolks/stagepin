import { describe, expect, it } from 'vitest';
import { call, DASHBOARD, dash, linkToken, requestLoginCode, requestMagicLink } from './helpers';

// The six-digit code in the sign-in email (POST /auth/code). Each test signs in from its own
// address, away from the shared per-IP limit.

const enter = (email: string, code: string) => call('POST', '/auth/code', { origin: DASHBOARD, ip: '203.0.113.120', body: { email, code } });
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('sign-in code', () => {
  it('opens a session once, for any case of the email', async () => {
    const email = 'code-one@example.com';
    const code = await requestLoginCode(email, '203.0.113.121');
    const res = await enter('Code-One@Example.com', code);
    expect(res.status).toBe(200);
    const me = await dash('GET', '/auth/me', res.body.session);
    expect(me.body.user.email).toBe(email);
    expect((await enter(email, code)).status).toBe(401);
  });

  it('does not work for another email', async () => {
    const code = await requestLoginCode('code-two@example.com', '203.0.113.122');
    const res = await enter('code-other@example.com', code);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
    expect((await enter('code-two@example.com', code)).status).toBe(200);
  });

  it('stops working after five wrong tries', async () => {
    const email = 'code-three@example.com';
    const code = await requestLoginCode(email, '203.0.113.123');
    for (let i = 0; i < 5; i++) expect((await enter(email, wrong(code))).status).toBe(401);
    expect((await enter(email, code)).status).toBe(401);
  });

  it('counts tries sent at the same moment', async () => {
    const email = 'code-burst@example.com';
    const code = await requestLoginCode(email, '203.0.113.124');
    const tries = Array.from({ length: 60 }, (_, i) => String((Number(code) + i + 1) % 1_000_000).padStart(6, '0'));
    // Every try from an address of its own, so that only the limit of the code itself can stop them.
    const send = (guess: string, i: number) => call('POST', '/auth/code', { origin: DASHBOARD, ip: `198.18.0.${i}`, body: { email, code: guess } });
    const answers = await Promise.all([...tries, code].map(send));
    expect(answers.map((r) => r.status)).toEqual(answers.map(() => 401));
  });

  it('limits tries per address, whatever the email, and not those that succeed', async () => {
    const ip = '203.0.113.125';
    const from = (email: string, code: string) => call('POST', '/auth/code', { origin: DASHBOARD, ip, body: { email, code } });
    const code = await requestLoginCode('code-office@example.com', ip);
    expect((await from('code-office@example.com', code)).status).toBe(200);
    // The email that was asked for counts too, the sign-in does not.
    const answers = await Promise.all(Array.from({ length: 30 }, (_, i) => from(`code-many-${i}@example.com`, '000000')));
    expect(answers.filter((r) => r.status === 401)).toHaveLength(19);
    expect(answers.filter((r) => r.status === 429)).toHaveLength(11);
  });

  it('sends five emails an hour to one address, also when asked all at once', async () => {
    const ask = (i: number) => call('POST', '/auth/magic-link', { origin: DASHBOARD, ip: `198.18.1.${i}`, body: { email: 'code-flood@example.com' } });
    const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => ask(i)));
    expect(answers.filter((r) => r.status === 200)).toHaveLength(5);
    expect(answers.filter((r) => r.status === 429)).toHaveLength(15);
  });

  it('leaves the link in the same email working after wrong codes', async () => {
    const email = 'code-link@example.com';
    const link = await requestMagicLink(email, undefined, '203.0.113.126');
    for (let i = 0; i < 6; i++) await call('POST', '/auth/code', { origin: DASHBOARD, ip: '203.0.113.126', body: { email, code: '000000' } });
    expect((await call('POST', '/auth/verify', { origin: DASHBOARD, body: { token: linkToken(link) } })).status).toBe(200);
  });

  it('accepts only six digits', async () => {
    expect((await enter('code-four@example.com', '12345')).status).toBe(400);
    expect((await enter('code-four@example.com', 'abcdef')).status).toBe(400);
  });
});
