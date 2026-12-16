import { useRef, useState } from 'preact/hooks';
import type { ComponentChildren, RefObject } from 'preact';
import { BRAND } from '@stagepin/shared/brand';
import type { ViewerDTO, WidgetVersionsResponse } from '@stagepin/shared/schemas';
import { Avatar } from './avatar';
import { viewerName, ViewerAvatar } from './dialogs';
import { useFocusTrap } from './focus';
import { useMorph } from './morph';
import { relativeTime } from './util';

/** Avatars in the bar before the rest become "+N". */
const MAX_AVATARS = 4;

export type DialogName = 'round' | 'share' | 'profile';

/** Who is signed in, for the account button. `name` is null until a guest gives one. */
export type Account = { name: string | null; email: string | null; avatarUrl: string | null; isMember: boolean };

type Props = {
  barRef: RefObject<HTMLDivElement | null>;
  commentsRef: RefObject<HTMLButtonElement | null>;
  commenting: boolean;
  openCount: number;
  panelOpen: boolean;
  versions: WidgetVersionsResponse | null;
  viewing: number | null;
  viewers: ViewerDTO[];
  account: Account;
  onMode: () => void;
  onPanel: () => void;
  onVersion: (number: number) => void;
  onDialog: (name: DialogName) => void;
  onSignOut: () => void;
};

/**
 * Outside Comment mode: a small pill with the switch, so the page stays clean. In Comment
 * mode the pill grows into a floating toolbar, as wide as its tools: the comments, rounds,
 * people, sharing and the account. The switch is the same element in both.
 */
export function Toolbar(props: Props) {
  const { commenting, openCount, panelOpen, versions, viewing, viewers } = props;
  const others = viewers.filter((v) => !v.isYou).sort((a, b) => Number(b.online) - Number(a.online));
  // Rounds are the team's business: the API sends them to members only.
  const canStartRound = props.account.isMember && versions !== null && viewing === null;
  const count = openCount > 99 ? '99+' : String(openCount);
  const tools = useMorph(props.barRef, commenting);
  // On the way out the tools are only a picture.
  const side = commenting ? {} : { inert: true, 'aria-hidden': true };
  return (
    <div ref={props.barRef} class={`toolbar${commenting ? ' bar' : ''}`} role="toolbar" aria-label={BRAND.name}>
      {tools && (
        <div key="start" class={`side start${commenting ? '' : ' leaving'}`} {...side}>
          <button
            type="button"
            ref={props.commentsRef}
            class="bar-btn comments"
            aria-label={`Comments, ${openCount} open`}
            aria-expanded={panelOpen}
            title={panelOpen ? 'Hide comments' : 'Show comments'}
            onClick={props.onPanel}
          >
            <CommentIcon />
            <span class="label">Comments</span>
            {openCount > 0 && <span class="count">{count}</span>}
          </button>
          {versions && versions.versions.length > 1 && (
            <select
              class="version-select"
              aria-label="Round"
              title="Earlier rounds are read only"
              value={String(viewing ?? versions.current)}
              onChange={(e) => props.onVersion(Number(e.currentTarget.value))}
            >
              {versions.versions.map((v) => (
                <option key={v.number} value={String(v.number)}>
                  {v.number === versions.current ? `${v.name} (current)` : v.name}
                </option>
              ))}
            </select>
          )}
          {canStartRound && (
            <button type="button" class="bar-btn wide-only" aria-label="New round" title="New round" onClick={() => props.onDialog('round')}>
              <NewRoundIcon />
              <span class="label">New round</span>
            </button>
          )}
        </div>
      )}
      <button
        key="mode"
        type="button"
        class="mode-switch"
        role="switch"
        aria-checked={commenting}
        aria-label="Comment mode"
        title={commenting ? 'Turn off to browse the page (C)' : 'Turn on to see and leave comments (C)'}
        onClick={props.onMode}
      >
        <span class="mode-label">Browse</span>
        <span class="track" aria-hidden="true">
          <span class="thumb" />
        </span>
        <span class="mode-label">Comment</span>
      </button>
      {!commenting && openCount > 0 && (
        <span key="count" class="mode-count" title={`${openCount} open on this page`}>
          {count}
        </span>
      )}
      {tools && (
        <div key="end" class={`side end${commenting ? '' : ' leaving'}`} {...side}>
          {others.length > 0 && (
            <button
              type="button"
              class="viewers wide-only"
              aria-label={`Viewed by ${others.map((v) => `${viewerName(v)}${v.online ? ' (here now)' : ''}`).join(', ')}`}
              onClick={() => props.onDialog('share')}
            >
              {others.slice(0, MAX_AVATARS).map((v) => (
                <span key={v.id} title={`${viewerName(v)} · ${v.online ? 'here now' : `viewed ${relativeTime(v.seenAt)}`}`}>
                  <ViewerAvatar viewer={v} />
                </span>
              ))}
              {others.length > MAX_AVATARS && <span class="more">+{others.length - MAX_AVATARS}</span>}
            </button>
          )}
          <button type="button" class="bar-btn" aria-label="Share" title="Share" onClick={() => props.onDialog('share')}>
            <ShareIcon />
            <span class="label">Share</span>
          </button>
          <AccountMenu account={props.account} canStartRound={canStartRound} onDialog={props.onDialog} onSignOut={props.onSignOut} />
        </div>
      )}
    </div>
  );
}

type AccountProps = { account: Account; canStartRound: boolean; onDialog: (name: DialogName) => void; onSignOut: () => void };

function AccountMenu({ account, canStartRound, onDialog, onSignOut }: AccountProps) {
  const [open, setOpen] = useState(false);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div class="account">
      <button
        type="button"
        class="account-btn"
        aria-label={`Account: ${account.name ?? 'no name yet'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={account.name ?? 'Your account'}
        onClick={() => setOpen((v) => !v)}
      >
        {account.name ? <Avatar name={account.name} src={account.avatarUrl} /> : <PersonIcon />}
      </button>
      {open && (
        <AccountItems onClose={() => setOpen(false)}>
          <div class="menu-who">
            <span class="author">{account.name ?? 'Guest'}</span>
            <span class="muted">{account.isMember ? 'Team member' : (account.email ?? 'No name or email yet')}</span>
          </div>
          {canStartRound && (
            <button type="button" role="menuitem" class="narrow-only" onClick={pick(() => onDialog('round'))}>
              New round
            </button>
          )}
          {account.isMember ? (
            <>
              <a role="menuitem" href={`${__DASHBOARD_URL__.replace(/\/$/, '')}/projects`} target="_blank" rel="noopener" onClick={() => setOpen(false)}>
                Open dashboard
              </a>
              <button type="button" role="menuitem" onClick={pick(onSignOut)}>
                Sign out
              </button>
            </>
          ) : (
            <button type="button" role="menuitem" onClick={pick(() => onDialog('profile'))}>
              {account.name ? 'Edit name and email' : 'Add name and email'}
            </button>
          )}
        </AccountItems>
      )}
    </div>
  );
}

function AccountItems({ onClose, children }: { onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <>
      {/* Catches a click anywhere else, the page included, and only closes the menu. */}
      <div class="menu-catch" onClick={onClose} />
      <div ref={ref} class="menu up" role="menu" aria-label="Account" tabIndex={-1}>
        {children}
      </div>
    </>
  );
}

const line = {
  viewBox: '0 0 16 16',
  width: 16,
  height: 16,
  'aria-hidden': true,
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 1.4,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const;

function CommentIcon() {
  return (
    <svg {...line}>
      <path d="M2.5 3.5h11v7.5H7.2L4.5 13.5V11h-2z" />
    </svg>
  );
}

function NewRoundIcon() {
  return (
    <svg {...line}>
      <path d="M9 1.8H4.2a1 1 0 0 0-1 1v10.4a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V5.6zM9 1.8v3.8h3.8M8 7.8v4M6 9.8h4" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg {...line}>
      <circle cx="6" cy="5" r="2.5" />
      <path d="M1.5 13.5v-1a3 3 0 0 1 3-3h3a3 3 0 0 1 3 3v1M10.5 2.7a2.5 2.5 0 0 1 0 4.6M12.2 9.7a3 3 0 0 1 2.3 2.9v.9" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg {...line}>
      <circle cx="8" cy="5.5" r="2.7" />
      <path d="M2.8 13.8a5.2 5.2 0 0 1 10.4 0" />
    </svg>
  );
}
