import { BRAND, CLIENT_BRAND } from '@stagepin/shared/brand';
import { mentionedNames } from '@stagepin/shared/mentions';
import type { PersonDTO } from '@stagepin/shared/schemas';
import type { Author } from './comments';
import { decryptText } from './crypto';
import type { Env, Project } from './env';
import { reserveNotice } from './limits';
import { teamPageLink } from './links';
import { sendMail } from './mail';
import { avatarPath, memberName } from './profile';

/** Someone who can be pinged in a project. The email never leaves the API. */
export type Person = {
  id: string;
  name: string;
  email: string;
  isMember: boolean;
  avatarUrl: string | null;
  /** The email is shown to be theirs: always so for the team, for a client once they entered an emailed code. */
  verified: boolean;
};

const MAX_PEOPLE = 200;
const EXCERPT = 500;
/** Emails one author can cause in an hour: a review link must not become a way to send spam. */
export const PINGS_PER_HOUR = 20;

/** The project's team first, then the clients who gave an email through one of its review links. */
export async function listPeople(env: Env, project: Project): Promise<Person[]> {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.email, u.display_name, u.avatar_updated_at, TRUE AS is_member, TRUE AS verified
       FROM users u
      WHERE u.id IN (SELECT user_id FROM workspace_members WHERE workspace_id = ?
                     UNION SELECT user_id FROM project_members WHERE project_id = ?)
     UNION ALL
     SELECT cl.id, cl.email, cl.display_name, NULL, FALSE,
            EXISTS (SELECT 1 FROM guests vg WHERE vg.client_id = cl.id AND vg.email_verified)
       FROM clients cl
      WHERE cl.id IN (SELECT client_id FROM guests WHERE project_id = ?)
      ORDER BY is_member DESC, display_name
      LIMIT ${MAX_PEOPLE}`,
  )
    .bind(project.workspaceId, project.id, project.id)
    .all<{ id: string; email: string; display_name: string | null; avatar_updated_at: string | null; is_member: boolean; verified: boolean }>();
  return results.map((r) => ({
    id: r.id,
    name: memberName(r.email, r.display_name),
    email: r.email,
    isMember: r.is_member,
    verified: r.verified,
    avatarUrl: r.is_member ? avatarPath(r.id, r.avatar_updated_at) : null,
  }));
}

export function personDto({ id, name, isMember, avatarUrl }: Person, viewer: Author): PersonDTO {
  const me = 'userId' in viewer ? viewer.userId : viewer.clientId;
  return { id, name, avatarUrl, isMember, isYou: id === me };
}

/**
 * The people of the project among `ids` whose "@Name" is in the text. Anyone else is left
 * out without an error: a comment is worth more than a ping that came too late.
 */
export async function mentionedPeople(env: Env, project: Project, body: string, ids: string[]): Promise<Person[]> {
  if (ids.length === 0) return [];
  const people = (await listPeople(env, project)).filter((p) => ids.includes(p.id));
  const names = mentionedNames(body, people.map((p) => p.name));
  return people.filter((p) => names.has(p.name));
}

type Ping = {
  project: Project;
  people: Person[];
  author: Author;
  authorName: string;
  body: string;
  number: number;
  pageUrl: string;
};

/** Names and text in a mail stay on one line, so nobody can shape the mail with them. */
export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

export function mentionMail(
  /** `body` is null when the text must stay out of the mail. */
  ping: { projectName: string; authorName: string; body: string | null; number: number },
  links: { page: string; dashboard: string | null },
): { subject: string; text: string } {
  const author = oneLine(ping.authorName);
  const body = oneLine(ping.body ?? '');
  const excerpt = body.length > EXCERPT ? `${body.slice(0, EXCERPT)}…` : body;
  return {
    subject: `${author} mentioned you in ${oneLine(ping.projectName)}`,
    text:
      `${author} mentioned you in comment #${ping.number}${excerpt ? `:\n\n${excerpt}` : '.'}\n\nOpen it on the page:\n${links.page}\n` +
      (links.dashboard ? `\nOpen in ${BRAND.name}:\n${links.dashboard}\n` : '') +
      `\nYou get this email because ${author} mentioned you.\n`,
  };
}

/** A client gets in by a review link, so theirs goes into the address: the newest that still works. */
async function reviewTokenOf(env: Env, projectId: string, clientId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT l.url_enc FROM guests g JOIN review_links l ON l.id = g.review_link_id
      WHERE g.client_id = ? AND g.project_id = ? AND l.revoked_at IS NULL AND l.url_enc IS NOT NULL
      ORDER BY g.created_at DESC LIMIT 1`,
  )
    .bind(clientId, projectId)
    .first<{ url_enc: string }>();
  const url = await decryptText(row?.url_enc, env.JWT_SECRET);
  return url ? new URL(url).searchParams.get('review') : null;
}

async function recentPings(env: Env, author: Author): Promise<number> {
  const row = await env.DB.prepare('SELECT COALESCE(SUM(pings), 0)::int AS n FROM comment_log WHERE author_id = ? AND created_at > ?')
    .bind('userId' in author ? author.userId : author.guestId, new Date(Date.now() - 60 * 60 * 1000).toISOString())
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function deliver(env: Env, ping: Ping): Promise<void> {
  const me = 'userId' in ping.author ? ping.author.userId : ping.author.clientId;
  // Anyone can type somebody else's email as a guest. Until a code has shown it is theirs, a
  // guest cannot cause mail to it, and what a member writes stays on the site.
  const people = ping.people.filter((p) => p.id !== me && (p.verified || 'userId' in ping.author));
  if (people.length === 0 || (await recentPings(env, ping.author)) > PINGS_PER_HOUR) return;
  for (const person of people) {
    try {
      if (!(await reserveNotice(env, ping.project.id))) return console.error('[mention] daily mail limit reached');
      const page = new URL(ping.pageUrl);
      const token = person.isMember ? null : await reviewTokenOf(env, ping.project.id, person.id);
      if (token) page.searchParams.set('review', token);
      page.hash = `${BRAND.slug}-${ping.number}`;
      const dashboard = person.isMember ? `${env.DASHBOARD_URL.replace(/\/$/, '')}/projects/${ping.project.id}` : null;
      await sendMail(env, {
        to: [person.email],
        // A client knows the agency, not the product.
        ...(person.isMember ? {} : { brand: CLIENT_BRAND.name }),
        ...mentionMail({ ...ping, body: person.verified ? ping.body : null, projectName: ping.project.name }, { page: person.isMember ? await teamPageLink(env, ping.project.id, page.toString()) : page.toString(), dashboard }),
      });
    } catch (error) {
      console.error('[mention] email failed', error);
    }
  }
}

/** Emails everyone mentioned, each on their own, without delaying the response. Never throws. */
export function notifyMentioned(env: Env, ping: Ping): void {
  if (ping.people.length === 0) return;
  const sending = deliver(env, ping).catch((error) => console.error('[mention] failed', error));
  env.waitUntil?.(sending);
}
