// Separate bundle (review-share.js): what the Share dialog holds, with its own copy of Preact.
// Loaded when the bar with its Share button appears, so the main bundle does not carry it.
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BRAND } from '@stagepin/shared/brand';
import { looksLikeEmail, splitEmails } from '@stagepin/shared/emails';
import { ROLE_NAMES } from '@stagepin/shared/roles';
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
/* In the dialog's header, left of its close button. */
.modal { position: relative; }
.copy-link { position: absolute; top: 4px; right: 48px; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 8px; border: 0; border-radius: 8px; background: transparent; color: var(--accent); font: inherit; font-size: 14px; font-weight: 500; }
.copy-link:hover:not(:disabled) { background: var(--accent-soft); }
.copy-link:disabled { opacity: 0.5; cursor: default; }
.modal .by-hand { margin: 0 0 16px; }
.by-hand input { text-overflow: ellipsis; }
.invite { display: flex; gap: 8px; }
.modal .invite .field { flex: 1; min-width: 0; margin: 0; }
.modal .invite input { margin-top: 0; }
.modal .access-title { margin: 16px 0 4px; }
.access { max-height: 220px; overflow-y: auto; margin: 0; padding: 0; list-style: none; }
.access li { display: flex; align-items: center; gap: 12px; min-height: 44px; }
.access .avatar, .access .globe { flex: none; width: 28px; height: 28px; }
.access .globe { padding: 4px; box-sizing: border-box; }
.access .pending { opacity: 0.5; }
.access .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.access .role { flex: none; }
.modal .guests { margin: 12px 0 4px; }
`;

/** Takes the link along. Without access to the clipboard the link appears, selected, to copy by hand. */
function CopyLink({ link }: { link: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [byHand, setByHand] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const done = link !== null && copied === link;
  useEffect(() => {
    if (byHand) input.current?.focus();
  }, [byHand]);
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
      setByHand(false);
    } catch {
      setByHand(true);
      input.current?.select();
    }
  };
  return (
    <>
      <button type="button" class="copy-link" disabled={!link} onClick={copy}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          {done ? (
            <path d="M20 6 9 17l-5-5" />
          ) : (
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          )}
        </svg>
        {done ? 'Copied' : 'Copy link'}
      </button>
      <span class="visually-hidden" role="status">
        {done ? 'Link copied' : ''}
      </span>
      {byHand && (
        <label class="field by-hand">
          Copy this link by hand
          <input ref={input} type="text" readOnly value={link ?? ''} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

/** The most that the window to confirm takes at once. */
const MAX_EMAILS = 10;

const seen = (v: ViewerDTO) => (v.online ? 'here now' : relativeTime(v.seenAt));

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

/**
 * Opens the small dashboard window that sends the invites once the person agrees there. The
 * widget cannot send them itself: this site's scripts can read its token.
 */
function openConfirm(token: string, emails: string[]): Window | null {
  const { pid } = JSON.parse(atob((token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/'))) as { pid: string };
  const query = new URLSearchParams({ project: pid, emails: emails.join(',') });
  return window.open(`${__DASHBOARD_URL__.replace(/\/$/, '')}/confirm-invite?${query}`, `${BRAND.slug}-invite`, 'popup,width=480,height=560');
}

/** Emails of people to add to the team, as in the dashboard. `onInvited` follows once some were sent. */
function Invite({ who, onInvited }: { who: string; onInvited: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const popup = useRef<Window | null>(null);
  const emails = splitEmails(text);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== new URL(__DASHBOARD_URL__).origin || event.source !== popup.current) return;
      const data = event.data as { type?: unknown; left?: unknown } | null;
      if (data?.type !== `${BRAND.slug}:invited`) return;
      // What did not go through stays in the field.
      setText(Array.isArray(data.left) ? data.left.join(', ') : '');
      onInvited();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const submit = (e: Event) => {
    e.preventDefault();
    if (emails.length === 0) return;
    const wrong = emails.find((email) => !looksLikeEmail(email));
    if (wrong) return setError(`“${wrong}” is not a valid email`);
    if (emails.length > MAX_EMAILS) return setError(`Invite up to ${MAX_EMAILS} people at once`);
    popup.current = openConfirm(who, emails);
    setError(popup.current ? null : 'Allow pop-ups for this site to invite people.');
  };

  return (
    <form onSubmit={submit} noValidate>
      <div class="invite">
        <div class="field">
          <input
            type="text"
            inputMode="email"
            autoComplete="off"
            aria-label="Emails to invite"
            placeholder="Add emails to invite"
            value={text}
            onInput={(e) => setText(e.currentTarget.value)}
          />
        </div>
        <button type="submit" class="btn primary" disabled={emails.length === 0}>
          Invite
        </button>
      </div>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

const AnyoneRow = () => (
  <li>
    <svg class="globe" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20" />
    </svg>
    <span class="name">Anyone with the link</span>
    <span class="role muted">can comment</span>
  </li>
);

/** Who can open the site's comments, as in the dashboard's Share, and the way to invite more. */
function Access({ ask, who, viewers }: { ask: Ask; who: string; viewers: ViewerDTO[] }) {
  const [team, setTeam] = useState(known?.who === who ? known.team : null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    loadTeam(ask, who)
      .then(setTeam)
      .catch((err) => team || setError(errorMessage(err, 'Could not load the team')));
  useEffect(() => {
    // Someone may have joined since: checked behind the list that is already there.
    void refresh();
  }, []);

  return (
    <>
      <Invite who={who} onInvited={refresh} />
      <h3 class="access-title">Who has access</h3>
      <ul class="access" aria-label="Who has access" tabIndex={0}>
        {!__EXTENSION__ && <AnyoneRow />}
        {team?.members.map((m) => {
          const viewer = viewers.find((v) => v.id === m.userId);
          return (
            <li key={m.userId} title={viewer ? `${m.email}, ${seen(viewer)}` : m.email}>
              {viewer ? <ViewerAvatar viewer={viewer} /> : <Avatar name={m.name} src={m.avatarUrl} />}
              <span class="name">
                {m.name}
                {m.me && <span class="muted"> (you)</span>}
              </span>
              <span class="role muted">{ROLE_NAMES[m.role]}</span>
            </li>
          );
        })}
        {team?.invites.map((i) => (
          <li key={i.id}>
            <span class="pending">
              <Avatar name={i.email} />
            </span>
            <span class="name" title={i.email}>
              {i.email}
            </span>
            <span class="role muted">invited</span>
          </li>
        ))}
      </ul>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** The link that lets a guest comment, who has access, and who has opened the site so far. */
function Share({ ask, who, link, failed, viewers }: ShareProps) {
  // The team is in the list of access already; a client sees everyone in one list.
  const visitors = ask ? viewers.filter((v) => !v.isMember) : viewers;
  return (
    <>
      {__EXTENSION__ ? (
        // Without the head script the link opens a site with no widget on it.
        <p>Comments here show only to your team, each with the extension. To share a link with anyone, add the code to the site.</p>
      ) : (
        <CopyLink link={link} />
      )}
      {failed && !__EXTENSION__ && (
        <p class="error" role="alert">
          Could not get the link. Close this and try again.
        </p>
      )}
      {ask ? (
        <Access ask={ask} who={who} viewers={viewers} />
      ) : __EXTENSION__ ? null : (
        <ul class="access">
          <AnyoneRow />
        </ul>
      )}
      {visitors.length > 0 && (
        <>
          <h3 class="guests">{ask ? 'Guests' : 'Viewed by'}</h3>
          <ul class="access" aria-label={ask ? 'Guests' : 'Viewed by'} tabIndex={0}>
            {visitors.map((v) => (
              <li key={v.id}>
                <ViewerAvatar viewer={v} />
                <span class="name">
                  {viewerName(v)}
                  {v.isYou && <span class="muted"> (you)</span>}
                </span>
                <span class="role muted" title={exactTime(v.seenAt)}>
                  {seen(v)}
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
