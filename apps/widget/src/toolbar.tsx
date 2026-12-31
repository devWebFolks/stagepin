import { useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import type { ViewerDTO } from '@stagepin/shared/schemas';
import { line, VideoIcon } from './icons';
import { Avatar, ViewerAvatar, viewerName } from './avatar';
import { Menu } from './menu';
import { useMorph } from './morph';
import { PhoneIcon } from './stage';
import { relativeTime } from './util';

/** Avatars in the bar before the rest become "+N". */
const MAX_AVATARS = 4;

/** `join` asks a client who they are before Comment mode, `profile` lets them change it. */
export type DialogName = 'share' | 'profile' | 'join';

/** Who is signed in, for the account button. `name` is null until a guest gives one. */
export type Account = { name: string | null; email: string | null; avatarUrl: string | null; isMember: boolean };

type Props = {
  barRef: RefObject<HTMLDivElement | null>;
  commentsRef: RefObject<HTMLButtonElement | null>;
  commenting: boolean;
  panelOpen: boolean;
  /** Something on the site is new to this person. */
  unread: boolean;
  /** The page is shown in a narrower frame. */
  responsive: boolean;
  viewers: ViewerDTO[];
  account: Account;
  onMode: () => void;
  onPanel: () => void;
  onResponsive: () => void;
  /** Null where recording is not possible. */
  onRecord: (() => void) | null;
  onDialog: (name: DialogName) => void;
  onSignOut: () => void;
};

/**
 * Outside Comment mode: only the logo, so the page stays clean; under the pointer it opens into
 * a button that says what it does. A press opens it into a bar along the bottom edge, below the
 * page: the comments, people, sharing and the account. The button and the switch in the middle
 * of the bar are the same element.
 */
export function Toolbar(props: Props) {
  const { commenting, panelOpen, viewers } = props;
  const others = viewers.filter((v) => !v.isYou).sort((a, b) => Number(b.online) - Number(a.online));
  const tools = useMorph(props.barRef, commenting);
  // Just turned off with the pointer still on it: stays the logo until the pointer has left.
  const [quiet, setQuiet] = useState(false);
  // On the way out the tools are only a picture.
  const side = commenting ? {} : { inert: true, 'aria-hidden': true };
  return (
    <div
      ref={props.barRef}
      class={`toolbar${commenting ? ' bar' : tools || quiet ? ' rest' : ''}`}
      role="toolbar"
      aria-label="Review"
      onPointerLeave={() => setQuiet(false)}
    >
      {tools && (
        <div key="start" class={`side start${commenting ? '' : ' leaving'}`} {...side}>
          <button
            type="button"
            ref={props.commentsRef}
            class="bar-btn comments"
            aria-label={props.unread ? 'Comments, some unread' : 'Comments'}
            aria-expanded={panelOpen}
            title={panelOpen ? 'Hide comments' : 'Show comments'}
            onClick={props.onPanel}
          >
            <span class="face">
              <CommentIcon />
              {props.unread && <span class="new-dot" />}
            </span>
            <span class="label">Comments</span>
          </button>
          <button
            type="button"
            class="bar-btn wide-only"
            aria-pressed={props.responsive}
            title={props.responsive ? 'Back to full width' : 'See the page at phone or tablet width'}
            onClick={props.onResponsive}
          >
            <PhoneIcon />
            Responsive
          </button>
          {props.onRecord && (
            <button type="button" class="bar-btn wide-only record" title="Record your screen and voice" onClick={props.onRecord}>
              <VideoIcon />
              Record
            </button>
          )}
        </div>
      )}
      <button
        key="mode"
        type="button"
        class={commenting ? 'mode-switch' : 'launch'}
        role="switch"
        aria-checked={commenting}
        aria-label="Comment mode"
        title={commenting ? 'Turn off to browse the page (C)' : `Turn on to comment the page (C)${props.unread ? '. There are unread comments' : ''}`}
        onClick={() => {
          setQuiet(commenting);
          props.onMode();
        }}
      >
        {commenting ? (
          <>
            <span class="mode-label">Browse</span>
            <span class="track" aria-hidden="true">
              <span class="thumb" />
            </span>
            <span class="mode-label">Comment</span>
          </>
        ) : (
          <>
            <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
              <path d="M5.66 3.77L6.59 0.31A0.42 0.42 0 0 1 7.41 0.31L8.34 3.77L11.44 1.98A0.42 0.42 0 0 1 12.02 2.56L10.23 5.66L13.69 6.59A0.42 0.42 0 0 1 13.69 7.41L10.23 8.34L12.02 11.44A0.42 0.42 0 0 1 11.44 12.02L8.34 10.23L7.41 13.69A0.42 0.42 0 0 1 6.59 13.69L5.66 10.23L2.56 12.02A0.42 0.42 0 0 1 1.98 11.44L3.77 8.34L0.31 7.41A0.42 0.42 0 0 1 0.31 6.59L3.77 5.66L1.98 2.56A0.42 0.42 0 0 1 2.56 1.98Z" fill="#ffd449" />
            </svg>
            <span>Turn on comments</span>
            {props.unread && <i class="new-dot" />}
          </>
        )}
      </button>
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
          <AccountMenu account={props.account} onDialog={props.onDialog} onSignOut={props.onSignOut} />
        </div>
      )}
    </div>
  );
}

type AccountProps = { account: Account; onDialog: (name: DialogName) => void; onSignOut: () => void };

function AccountMenu({ account, onDialog, onSignOut }: AccountProps) {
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
        <Menu label="Account" class="up" onClose={() => setOpen(false)}>
          <div class="menu-who">
            <span class="author">{account.name ?? 'Guest'}</span>
            <span class="muted">{account.isMember ? 'Team member' : (account.email ?? 'No name or email yet')}</span>
          </div>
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
        </Menu>
      )}
    </div>
  );
}

function CommentIcon() {
  return (
    <svg {...line}>
      <path d="M2.5 3.5h11v7.5H7.2L4.5 13.5V11h-2z" />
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
