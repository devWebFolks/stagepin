// Separate bundle (review-share.js): what the Share dialog holds, with its own copy of Preact.
// Loaded when the bar with its Share button appears, so the main bundle does not carry it.
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CreateInviteResponse, ProjectTeamResponse, ViewerDTO } from '@stagepin/shared/schemas';
import { Avatar, ViewerAvatar, viewerName } from './avatar';
import { errorMessage, exactTime, relativeTime } from './util';

/** A request with the member's token. */
type Ask = <T>(method: string, path: string, body?: unknown) => Promise<T>;
export type ShareProps = {
  /** Null for a client, who sees no team and cannot invite. */
  ask: Ask | null;
  /** The session's token: another one means another person. */
  who: string;
  /** Null until it is known. */
  link: string | null;
  failed: boolean;
  viewers: ViewerDTO[];
};
/** Shows the contents in `box`, or updates them; without a box it loads the team ahead. */
export type RenderShare = (box: HTMLElement | null, props: ShareProps) => void;

const CSS = `
.copy-row { display: flex; gap: 8px; margin-top: 4px; }
.copy-row input { flex: 1; min-width: 0; margin-top: 0 !important; text-overflow: ellipsis; }
.people { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
.people li { display: flex; align-items: center; gap: 10px; min-width: 0; }
.person { display: flex; flex-direction: column; min-width: 0; line-height: 1.35; }
.person .author { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.person .time { font-size: 12px; }
.modal p.access { margin: 0 0 8px; }
.team-list { display: flex; flex-direction: column; gap: 12px; max-height: 208px; overflow-y: auto; margin: 16px 0 0; padding: 0; list-style: none; }
.team-list li { display: flex; align-items: center; gap: 10px; min-width: 0; }
.team-list .avatar { flex: none; }
.team-name { display: flex; align-items: center; gap: 6px; min-width: 0; }
.team-list .person { flex: 1; }
.team-list .time { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag { flex: none; padding: 1px 8px; border-radius: 999px; background: #f3f4f6; color: #374151; font-size: 12px; line-height: 18px; }
.tag.owner { background: var(--accent-soft); color: var(--accent); }
.modal p.sent { margin: 0 0 8px; font-size: 13px; }
`;

type CopyRowProps = { label: string; value: string | null; action: string; primary?: boolean; placeholder?: string };

/** A link to take along: the field selects itself, the button copies. */
function CopyRow({ label, value, action, primary = false, placeholder = '' }: CopyRowProps) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const done = value !== null && copied === value;
  const copy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      // No clipboard access on this site: leave the link selected for Ctrl/Cmd+C.
      input.current?.select();
    }
  };
  return (
    <div class="field copy-row">
      <input ref={input} type="text" readOnly aria-label={label} value={value ?? ''} placeholder={placeholder} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" class={primary ? 'btn primary' : 'btn'} disabled={!value} onClick={copy}>
        {done ? 'Copied' : action}
      </button>
      <span class="visually-hidden" role="status">
        {done ? 'Link copied' : ''}
      </span>
    </div>
  );
}

/** The team as last seen, so that the dialog opens with it. */
let known: { who: string; team: ProjectTeamResponse } | null = null;
let loading: { who: string; team: Promise<ProjectTeamResponse> } | null = null;

function loadTeam(ask: Ask, who: string): Promise<ProjectTeamResponse> {
  if (loading?.who === who) return loading.team;
  const before = known;
  const request = {
    who,
    team: ask<ProjectTeamResponse>('GET', '/team')
      .then((team) => {
        // An invite sent meanwhile brought a newer list.
        if (known !== before && known?.who === who) return known.team;
        known = { who, team };
        return team;
      })
      .finally(() => {
        if (loading === request) loading = null;
      }),
  };
  loading = request;
  return request.team;
}

/** Invites by email, and the people on the project. */
function Team({ ask, who }: { ask: Ask; who: string }) {
  const [team, setTeam] = useState(known?.who === who ? known.team : null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The last invite; with a link when the mail did not go out. */
  const [sent, setSent] = useState<{ email: string; url: string | null } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Someone may have joined since: checked behind the list that is already there.
    loadTeam(ask, who)
      .then(setTeam)
      .catch((err) => team || setError(errorMessage(err, 'Could not load the team')));
  }, []);

  const invite = async (e: Event) => {
    e.preventDefault();
    const to = email.trim();
    if (busy || !to) return;
    setBusy(true);
    setError(null);
    setSent(null);
    try {
      const res = await ask<CreateInviteResponse>('POST', '/team/invites', { email: to });
      known = { who, team: res.team };
      setTeam(res.team);
      setSent({ email: to, url: res.emailed ? null : res.invite.url });
      setEmail('');
    } catch (err) {
      setError(errorMessage(err, 'Could not send the invite. Try again.'));
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form onSubmit={invite}>
        <label class="field">
          Invite to the team
          <span class="copy-row">
            <input
              ref={input}
              type="email"
              required
              autocomplete="off"
              maxLength={320}
              placeholder="name@company.com"
              value={email}
              onInput={(e) => setEmail(e.currentTarget.value)}
            />
            <button type="submit" class="btn primary" disabled={busy || !email.trim()}>
              {busy ? 'Inviting…' : 'Invite'}
            </button>
          </span>
        </label>
      </form>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <div role="status">
        {sent && (
          <p class="sent">
            {sent.url ? `The email to ${sent.email} did not go out. Send them this link yourself. It works once, for 7 days.` : `Invite sent to ${sent.email}`}
          </p>
        )}
      </div>
      {sent?.url && <CopyRow label="Invite link" value={sent.url} action="Copy invite" />}
      {team && (
        <ul class="team-list" aria-label="Team" tabIndex={0}>
          {team.members.map((m) => (
            <li key={m.userId}>
              <Avatar name={m.name} src={m.avatarUrl} />
              <span class="person">
                <span class="team-name">
                  <span class="author">{m.name}</span>
                  {m.me && <span class="tag">You</span>}
                  {m.role === 'owner' && <span class="tag owner">Owner</span>}
                </span>
                <span class="time">{m.email}</span>
              </span>
            </li>
          ))}
          {team.invites.map((i) => (
            <li key={i.id}>
              <Avatar name={i.email ?? ''} />
              <span class="person">
                <span class="team-name">
                  <span class="author">{i.email}</span>
                  <span class="tag">Invited</span>
                </span>
                <span class="time">Has not joined yet</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The link that lets a client comment, and who has opened the site so far. */
function Share({ ask, who, link, failed, viewers }: ShareProps) {
  return (
    <>
      {ask && (
        <>
          <Team ask={ask} who={who} />
          <h3>Link for reviewers</h3>
        </>
      )}
      {__EXTENSION__ ? (
        // Without the head script the link opens a site with no widget on it.
        <p class="access">This site has no script, so only your team sees comments here, each with the extension. Add the script to share a link with anyone.</p>
      ) : (
        <>
          <p class="access">Anyone with the link can see the comments and add their own. No account needed.</p>
          <CopyRow label="Review link" value={link} action="Copy link" primary={!ask} placeholder={failed ? '' : 'Loading…'} />
        </>
      )}
      {failed && !__EXTENSION__ && (
        <p class="error" role="alert">
          Could not get the link. Close this and try again.
        </p>
      )}
      {viewers.length > 0 && (
        <>
          <h3>Viewed by</h3>
          <ul class="people" aria-label="Viewed by">
            {viewers.map((v) => (
              <li key={v.id}>
                <ViewerAvatar viewer={v} />
                <span class="person">
                  <span class="author">
                    {viewerName(v)}
                    {v.isYou && ' (you)'}
                  </span>
                  <span class="time" title={exactTime(v.seenAt)}>
                    {v.online ? 'Here now' : relativeTime(v.seenAt)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const show: RenderShare = (box, props) => {
  if (!box) {
    if (props.ask && known?.who !== props.who) loadTeam(props.ask, props.who).catch(() => undefined);
    return;
  }
  render(
    <>
      <style>{CSS}</style>
      <Share {...props} />
    </>,
    box,
  );
};

(window as unknown as { __stagepinShare?: RenderShare }).__stagepinShare = show;
