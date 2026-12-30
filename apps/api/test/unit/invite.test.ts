import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { sha256Hex } from '../../src/crypto';
import { createDb } from '../../src/db';
import type { Env } from '../../src/env';
import { openSession } from '../../src/routes/auth';
import { teamRoutes } from '../../src/routes/team';
import { migrate, pgliteExecutor } from '../../src/runtime/pglite';
import { createInvite, inviteMail } from '../../src/team';

async function makeEnv(): Promise<Env> {
  const root = resolve(import.meta.dirname, '../../../..');
  const pg = new PGlite();
  await migrate(pg, resolve(root, 'supabase/migrations'), resolve(root, 'apps/api/seed/dev.sql'));
  return {
    DB: createDb(pgliteExecutor(pg)),
    ENVIRONMENT: 'production',
    RESEND_API_KEY: 'test',
    EMAIL_FROM: 'bitmorepop <a@example.com>',
    DASHBOARD_URL: 'https://dash.example/app/',
    JWT_SECRET: 'x'.repeat(40),
  } as unknown as Env;
}

it('an invite whose mail cannot be sent still gives a link to pass on', async () => {
  const env = await makeEnv();
  const project = (await env.DB.prepare(
    `SELECT p.id, p.name, m.user_id FROM projects p JOIN workspace_members m ON m.workspace_id = p.workspace_id AND m.role = 'owner' LIMIT 1`,
  ).first<{ id: string; name: string; user_id: string }>())!;

  // What Resend answers without a verified sender domain.
  const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 403 }));
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await createInvite(env, project, project.user_id, 'new@example.com');
  expect(fetched).toHaveBeenCalledOnce();
  expect(logged).toHaveBeenCalledOnce();
  expect(res.emailed).toBe(false);
  expect(res.invite).toMatchObject({ email: 'new@example.com', url: expect.stringMatching(/^https:\/\/dash\.example\/app\/invite\/[A-Za-z0-9_-]{43}$/) });
  vi.restoreAllMocks();
});

it('a link made for nobody in particular, from before, lets nobody in', async () => {
  const env = await makeEnv();
  const project = (await env.DB.prepare('SELECT id FROM projects LIMIT 1').first<{ id: string }>())!;
  const token = 'n'.repeat(43);
  await env.DB.prepare(
    `INSERT INTO project_invites (id, project_id, token_hash, url_enc, created_by, expires_at)
     VALUES ('old', ?, ?, 'x', (SELECT id FROM users LIMIT 1), '2999-01-01T00:00:00.000Z')`,
  )
    .bind(project.id, await sha256Hex(token))
    .run();
  const preview = await teamRoutes.request(`/invites/${token}`, {}, env);
  expect(await preview.json()).toMatchObject({ status: 'revoked', email: '' });

  const session = await openSession(env, 'holder@example.com');
  teamRoutes.onError((err, c) => c.text(err.message, 400));
  const accept = await teamRoutes.request(`/invites/${token}/accept`, { method: 'POST', headers: { Authorization: `Bearer ${session}` } }, env);
  expect(await accept.text()).toBe('This invite link is no longer active. Ask for a new one.');
  expect(await env.DB.prepare('SELECT 1 AS ok FROM project_members WHERE project_id = ?').bind(project.id).first()).toBeNull();
});

it('the email cannot be shaped by names', () => {
  const mail = inviteMail({ projectName: 'A\nB', inviterName: 'Eve\r\nBcc: x', url: 'https://dash.example/invite/t' });
  expect(mail.subject).toBe('Eve Bcc: x invited you to A B');
  expect(mail.text).toContain('https://dash.example/invite/t');
});
