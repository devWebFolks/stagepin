import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { createDb } from '../../src/db';
import type { Env } from '../../src/env';
import { migrate, pgliteExecutor } from '../../src/runtime/pglite';
import { createInvite, inviteMail } from '../../src/team';

it('an invite whose mail cannot be sent still gives a link to pass on', async () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const pg = new PGlite();
  await migrate(pg, resolve(root, 'supabase/migrations'), resolve(root, 'apps/api/seed/dev.sql'));
  const env = {
    DB: createDb(pgliteExecutor(pg)),
    ENVIRONMENT: 'production',
    RESEND_API_KEY: 'test',
    EMAIL_FROM: 'Stagepin <a@example.com>',
    DASHBOARD_URL: 'https://dash.example/app/',
    JWT_SECRET: 'x'.repeat(40),
  } as unknown as Env;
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

it('the email cannot be shaped by names', () => {
  const mail = inviteMail({ projectName: 'A\nB', inviterName: 'Eve\r\nBcc: x', url: 'https://dash.example/invite/t' });
  expect(mail.subject).toBe('Eve Bcc: x invited you to A B');
  expect(mail.text).toContain('https://dash.example/invite/t');
});
