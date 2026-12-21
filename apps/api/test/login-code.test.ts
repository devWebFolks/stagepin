import { describe, expect, it } from 'vitest';
import { call, DASHBOARD, dash, requestLoginCode } from './helpers';

// The six-digit code in the sign-in email (POST /auth/code). Each test signs in from its own
// address, away from the shared per-IP limit.

const enter = (email: string, code: string) => call('POST', '/auth/code', { origin: DASHBOARD, body: { email, code } });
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

  it('accepts only six digits', async () => {
    expect((await enter('code-four@example.com', '12345')).status).toBe(400);
    expect((await enter('code-four@example.com', 'abcdef')).status).toBe(400);
  });
});
