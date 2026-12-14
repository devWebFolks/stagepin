import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { anchor, BASE, context, CRON_SECRET, dash, MAIL_LOG, signIn, STAGING, widget } from './helpers';

// "Approve round": a client signs the current round off in the widget, the team sees who
// and when in the dashboard and in the email digest. Only clients approve.

const OWNER = 'approvals-owner@example.com';
let owner: string;
let project: { id: string; publicKey: string };
let member: string;
let token: string;
let guest: string;

const q = (path: string) => `${path}?projectKey=${project.publicKey}`;
const approve = (who: string, round = 1) => widget('POST', q('/approval'), who, { round });
const withdraw = (who: string, round = 1) => widget('POST', q('/approval/withdraw'), who, { round });
const rounds = async () => (await dash('GET', `/projects/${project.id}/versions`, owner)).body.versions;
const newGuest = async () =>
  (await widget('POST', '/guest/session', undefined, { projectKey: project.publicKey, reviewToken: token })).body.token as string;
const rename = (who: string, displayName: string) => widget('PATCH', '/guest/me', who, { projectKey: project.publicKey, displayName });
const runDigest = () => fetch(`${BASE}/v1/internal/digest`, { method: 'POST', headers: { 'X-Cron-Secret': CRON_SECRET } });
const digests = () => readFileSync(MAIL_LOG, 'utf8').split('\n').filter((l) => l.includes(`digest to=${OWNER}`));

beforeAll(async () => {
  owner = await signIn(OWNER, '203.0.113.90');
  project = (await dash('POST', '/projects', owner, { name: 'Approvals', allowedHosts: ['localhost'] })).body.project;
  member = (await dash('POST', '/widget/member-token', owner, { projectKey: project.publicKey, origin: STAGING })).body.token;
  token = (await dash('POST', `/projects/${project.id}/review-links`, owner, { label: 'Client', targetUrl: `${STAGING}/` })).body.token;
  guest = await newGuest();
});

describe('approving a round', () => {
  it('needs a name, a client and the current round', async () => {
    expect((await approve(guest)).body.error.code).toBe('validation');
    await rename(guest, 'Gail');
    expect((await approve(member)).body.error.code).toBe('forbidden');
    expect((await widget('POST', q('/approval'), undefined, { round: 1 })).status).toBe(401);
    expect((await approve(guest, 2)).body.error.message).toContain('new round');
    expect((await rounds())[0].approvals).toEqual([]);
  });

  it('records who, when and how many comments were open, once per person', async () => {
    const root = { projectKey: project.publicKey, pageUrl: `${STAGING}/`, body: 'Open one', anchor, context };
    await widget('POST', '/comments', member, root);
    const first = await approve(guest);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ open: 1, approvedAt: expect.any(String) });
    expect((await approve(guest)).body.approvedAt).toBe(first.body.approvedAt);

    // The record keeps the name it was given under.
    await rename(guest, 'Someone else');
    expect((await rounds())[0].approvals).toEqual([{ name: 'Gail', approvedAt: first.body.approvedAt, openComments: 1 }]);
    expect((await widget('GET', q('/versions'), guest)).body.approval).toEqual(first.body);
    expect((await widget('GET', q('/versions'), member)).body.approval).toBeUndefined();

    const second = await newGuest();
    await rename(second, 'Hugo');
    expect((await widget('GET', q('/versions'), second)).body.approval).toEqual({ open: 1, approvedAt: null });
    await approve(second);
    expect((await rounds())[0].approvals.map((a: { name: string }) => a.name)).toEqual(['Gail', 'Hugo']);
    await withdraw(second);
  });

  it('is told to the team by email, and so is taking it back', async () => {
    await runDigest();
    expect(digests().at(-1)).toContain('subject=Approvals: Gail approved Round 1');
    const before = digests().length;

    expect((await withdraw(guest)).body.approvedAt).toBeNull();
    expect((await rounds())[0].approvals).toEqual([]);
    await runDigest();
    expect(digests()).toHaveLength(before + 1);
    expect(digests().at(-1)).toContain('subject=Approvals: Gail withdrew the approval of Round 1');
    await runDigest();
    expect(digests()).toHaveLength(before + 1);
    // Straight back on again would alert the team over and over.
    expect((await approve(guest)).body.error.code).toBe('rate_limited');
  });

  it('stays with its round when the next one starts', async () => {
    const third = await newGuest();
    await rename(third, 'Iris');
    await approve(third);
    await dash('POST', `/projects/${project.id}/versions`, owner, {});
    const [next, earlier] = await rounds();
    expect(next.approvals).toEqual([]);
    expect(earlier.approvals).toEqual([expect.objectContaining({ name: 'Iris' })]);
    expect((await approve(third, 1)).body.error.code).toBe('validation');
    expect((await withdraw(third, 1)).body.error.code).toBe('validation');
    expect((await widget('GET', q('/versions'), third)).body.approval).toEqual({ open: 1, approvedAt: null });
  });
});
