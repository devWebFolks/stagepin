// Separate bundle (review-share.js): what the Share dialog holds, with its own copy of Preact.
// Loaded when the bar with its Share button appears, so the main bundle does not carry it.
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ProjectTeamResponse, ViewerDTO } from '@stagepin/shared/schemas';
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
.team-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.modal .team-head h3 { margin: 0; }
.team-head .btn { display: inline-flex; align-items: center; text-decoration: none; color: inherit; }
.team-list { display: flex; flex-direction: column; gap: 12px; max-height: 208px; overflow-y: auto; margin: 16px 0 0; padding: 0; list-style: none; }
.team-list li { display: flex; align-items: center; gap: 10px; min-width: 0; }
.team-list .avatar { flex: none; }
.team-name { display: flex; align-items: center; gap: 6px; min-width: 0; }
.team-list .person { flex: 1; }
.team-list .time { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag { flex: none; padding: 1px 8px; border-radius: 999px; background: #f3f4f6; color: #374151; font-size: 12px; line-height: 18px; }
.tag.owner { background: var(--accent-soft); color: var(--accent); }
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
  const request = {
    who,
    team: ask<ProjectTeamResponse>('GET', '/team')
      .then((team) => {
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

/** The site in the dashboard with its Share open, which invites by email. Only there can people be invited: this site's scripts can read the widget's token. */
function invitePage(token: string): string {
  const { pid } = JSON.parse(atob((token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/'))) as { pid: string };
  return `${__DASHBOARD_URL__.replace(/\/$/, '')}/projects/${pid}/links`;
}

/** The people on the project, and the way to invite more. */
function Team({ ask, who }: { ask: Ask; who: string }) {
  const [team, setTeam] = useState(known?.who === who ? known.team : null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Someone may have joined since: checked behind the list that is already there.
    loadTeam(ask, who)
      .then(setTeam)
      .catch((err) => team || setError(errorMessage(err, 'Could not load the team')));
  }, []);

  return (
    <>
      <div class="team-head">
        <h3>Team</h3>
        <a class="btn" href={invitePage(who)} target="_blank" rel="noopener" aria-label="Invite to the team, opens Stagepin in a new tab">
          Invite
        </a>
      </div>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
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
          <h3>Link to the site</h3>
        </>
      )}
      <p class="access">Anyone with the link can see the comments and add their own. No account needed.</p>
      <CopyRow label="Review link" value={link} action="Copy link" primary={!ask} placeholder={failed ? '' : 'Loading…'} />
      {failed && (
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
