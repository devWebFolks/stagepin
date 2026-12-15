import { useEffect, useRef, useState } from 'preact/hooks';
import { browserLabel, deviceLabel, osLabel, viewportLabel } from '@stagepin/shared/context';
import type { CommentDTO, CommentReplyDTO } from '@stagepin/shared/schemas';
import { Avatar } from './avatar';
import { useFocusTrap } from './focus';
import { EyeIcon, InReviewLine, type CardActions, type PlacementStatus } from './panel';
import { BAR_HEIGHT, errorMessage, exactTime, relativeTime } from './util';
import { looksLikeEmail, type GuestProfile } from './session';

const WIDTH = 360;
const PIN = 30;
const GAP = 12;
const EDGE = 8;

function Screenshot({ id, load }: { id: string; load: (id: string) => Promise<Blob> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    load(id)
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);
  if (failed) return <p class="muted small">Screenshot unavailable</p>;
  if (!url) return <div class="shot placeholder" aria-hidden="true" />;
  return (
    <>
      <button type="button" class="shot" aria-label="Open screenshot full size" onClick={() => setLarge(true)}>
        <img src={url} alt="Screenshot attached to the comment" />
      </button>
      {large && <Lightbox url={url} onClose={() => setLarge(false)} />}
    </>
  );
}

/** Full-screen view of a screenshot. Closes on Esc, the close button or a click outside the image. */
function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <div
      ref={ref}
      class="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot"
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <img src={url} alt="Full-size screenshot" />
      <div class="lightbox-bar">
        <a class="btn" href={url} target="_blank" rel="noopener">
          Open in new tab
        </a>
        <button type="button" class="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function Details({ comment }: { comment: CommentDTO }) {
  const ctx = comment.context;
  if (!ctx) return null;
  const rows: [string, string][] = [
    ['Viewport', viewportLabel(ctx)],
    ['Screen', `${ctx.screen.w} × ${ctx.screen.h} @${ctx.dpr}x`],
    ['Breakpoint', ctx.breakpoint],
    ['Browser', browserLabel(ctx)],
    ['OS', osLabel(ctx)],
    ['Device', `${deviceLabel(ctx)}${ctx.touch ? ', touch' : ''}`],
    ['Scroll', `${ctx.scroll.x}, ${ctx.scroll.y}`],
    ['Language', ctx.language],
  ];
  return (
    <details class="details">
      <summary>Details</summary>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function EditableBody({ body, onSave, onCancel }: { body: string; onSave: (b: string) => Promise<void>; onCancel: () => void }) {
  const [value, setValue] = useState(body);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      class="edit"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await onSave(value.trim());
        } catch (err) {
          setError(errorMessage(err, 'Could not save'));
        }
      }}
    >
      <textarea aria-label="Edit comment" maxLength={5000} value={value} onInput={(e) => setValue(e.currentTarget.value)} />
      {error && <div class="error">{error}</div>}
      <div class="row">
        <button type="button" class="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="btn primary" disabled={!value.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

function Reply({ reply, isMember, readOnly, actions }: { reply: CommentReplyDTO; isMember: boolean; readOnly: boolean; actions: CardActions }) {
  const [editing, setEditing] = useState(false);
  return (
    <li class="msg reply">
      <Avatar name={reply.authorName} src={reply.authorAvatar} />
      <div class="msg-main">
        <span class="msg-head">
          <span class="author">{reply.authorName}</span>
          <span class="time" title={exactTime(reply.createdAt)}>
            {relativeTime(reply.createdAt)}
          </span>
        </span>
        {editing ? (
          <EditableBody
            body={reply.body}
            onCancel={() => setEditing(false)}
            onSave={async (b) => {
              await actions.editBody(reply.id, b);
              setEditing(false);
            }}
          />
        ) : (
          <p class="body">{reply.body}</p>
        )}
        {!editing && !readOnly && (reply.mine || isMember) && (
          <div class="actions">
            {reply.mine && (
              <button type="button" class="link" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            <button
              type="button"
              class="link"
              onClick={() => {
                if (window.confirm('Delete this reply?')) void actions.remove(reply.id);
              }}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

type ThreadProps = {
  comment: CommentDTO;
  /** Where the comment's pin tip is in the viewport, when it is on screen. */
  pin: { x: number; y: number } | null;
  status: PlacementStatus;
  /** Right edge the popover must stay inside (the viewport, minus the open sidebar). */
  rightEdge: number;
  isMember: boolean;
  /** A thread of an earlier round: no replies, edits or status changes. */
  readOnly?: boolean;
  /** A guest who has not given a name and an email yet: the reply asks for them. */
  needsProfile: boolean;
  /** A guest's current (or remembered) name and email, to start the fields with. */
  profile: GuestProfile | null;
  myName: string;
  /** Avatar path of the person writing, when they are a member with a picture. */
  myAvatar?: string | null;
  actions: CardActions;
  onClose: () => void;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * The comment popover next to its pin: the whole thread, the reply field, and the
 * actions on the comment. The sidebar only lists comments; reading and replying happen here.
 */
export function Thread({ comment: c, pin, status, rightEdge, isMember, readOnly = false, needsProfile, profile, myName, myAvatar, actions, onClose }: ThreadProps) {
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [name, setName] = useState(profile?.name ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const profileReady = !needsProfile || (name.trim().length > 0 && looksLikeEmail(email));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });

  // A new reply scrolls the thread to its end; opening the thread starts at the comment.
  const seenReplies = useRef(c.replies.length);
  useEffect(() => {
    const list = listRef.current;
    if (list && c.replies.length > seenReplies.current) list.scrollTop = list.scrollHeight;
    seenReplies.current = c.replies.length;
  }, [c.replies.length]);

  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const sendReply = () => {
    const body = replyBody.trim();
    if (busy || !body || !profileReady) return;
    void run(async () => {
      await actions.reply(c, body, needsProfile ? { name: name.trim(), email: email.trim() } : undefined);
      setReplyBody('');
    }, 'Could not send the reply');
  };

  // Beside the pin: to its right when there is room, otherwise to its left. Without a
  // pin on screen (hidden element, lost location) it sits at the top of the free area.
  const width = Math.min(WIDTH, window.innerWidth - 2 * EDGE);
  const height = ref.current?.offsetHeight ?? 320;
  let left: number;
  let top: number;
  if (pin) {
    const right = pin.x + PIN + GAP;
    left = right + width + EDGE <= rightEdge ? right : pin.x - GAP - width;
    top = pin.y - PIN;
  } else {
    left = rightEdge - width - 2 * EDGE;
    top = 72;
  }
  left = clamp(left, EDGE, rightEdge - width - EDGE);
  top = clamp(top, EDGE, window.innerHeight - BAR_HEIGHT - height - EDGE);

  const canDelete = !readOnly && (c.mine || isMember);
  return (
    <section
      ref={ref}
      class="thread"
      role="dialog"
      aria-label={`Comment ${c.number} thread`}
      tabIndex={-1}
      style={{ left: `${left}px`, top: `${top}px`, width: `${width}px` }}
    >
      <header>
        <span class="title">Comment #{c.number}</span>
        <span class="thread-tools">
          <button type="button" class="tool" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => {
              // Copy link needs the share token; fetch it before the click that copies.
              actions.prepareLink();
              setMenu((v) => !v);
            }}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <circle cx="3" cy="8" r="1.4" />
              <circle cx="8" cy="8" r="1.4" />
              <circle cx="13" cy="8" r="1.4" />
            </svg>
          </button>
          {/* `inReview` is missing from an API that does not know it yet. */}
          {isMember && !readOnly && c.status === 'open' && c.inReview !== undefined && (
            <button
              type="button"
              class={`tool${c.inReview ? ' on' : ''}`}
              aria-label="In review"
              aria-pressed={c.inReview !== null}
              title={c.inReview ? 'Take out of review' : 'Mark as in review'}
              disabled={busy}
              onClick={() => run(() => actions.setInReview(c, !c.inReview), 'Could not update')}
            >
              <EyeIcon />
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              class={`tool${c.status === 'resolved' ? ' on' : ''}`}
              aria-label={c.status === 'open' ? 'Resolve' : 'Reopen'}
              title={c.status === 'open' ? 'Mark as resolved' : 'Reopen'}
              disabled={busy}
              onClick={() => run(() => actions.setStatus(c, c.status === 'open' ? 'resolved' : 'open'), 'Could not update')}
            >
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3">
                <circle cx="8" cy="8" r="6.3" />
                <path d="M5.2 8.2l2 2 3.6-4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          )}
          <button type="button" class="tool" aria-label="Close comment" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
            </svg>
          </button>
          {menu && (
            <div class="menu" role="menu">
              {c.mine && !readOnly && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    setEditing(true);
                  }}
                >
                  Edit
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(actions.linkTo(c))
                    .then(() => setCopied(true))
                    .catch(() => undefined);
                  setMenu(false);
                }}
              >
                Copy link
              </button>
              {canDelete && (
                <button
                  type="button"
                  role="menuitem"
                  class="danger"
                  onClick={() => {
                    setMenu(false);
                    if (window.confirm(`Delete comment ${c.number} and its replies?`)) void run(() => actions.remove(c.id), 'Could not delete');
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          )}
        </span>
      </header>

      <div class="thread-body" ref={listRef}>
        <ul class="msgs">
          <li class="msg">
            <Avatar name={c.authorName} src={c.authorAvatar} />
            <div class="msg-main">
              <span class="msg-head">
                <span class="author">{c.authorName}</span>
                <span class="time" title={exactTime(c.createdAt)}>
                  {relativeTime(c.createdAt)}
                </span>
              </span>
              {editing ? (
                <EditableBody
                  body={c.body}
                  onCancel={() => setEditing(false)}
                  onSave={async (b) => {
                    await actions.editBody(c.id, b);
                    setEditing(false);
                  }}
                />
              ) : (
                <p class="body">{c.body}</p>
              )}
              {status === 'hidden' && (
                <span class="badge" title="The element is on the page but not shown right now, for example in an inactive slide or at this screen size.">
                  Hidden right now
                </span>
              )}
              {status === 'detached' && <span class="badge">Location not found</span>}
              {c.inReview && <InReviewLine mark={c.inReview} />}
              {c.status === 'resolved' && c.resolvedBy && (
                <span class="resolved-by" title={c.resolvedAt ? exactTime(c.resolvedAt) : undefined}>
                  Resolved by {c.resolvedBy.name}
                  {c.resolvedAt && ` · ${relativeTime(c.resolvedAt)}`}
                </span>
              )}
              {c.hasScreenshot && <Screenshot id={c.id} load={actions.screenshot} />}
              {isMember && <Details comment={c} />}
            </div>
          </li>
          {c.replies.map((r) => (
            <Reply key={r.id} reply={r} isMember={isMember} readOnly={readOnly} actions={actions} />
          ))}
        </ul>
      </div>

      {!readOnly && (
      <form
        class="reply-box"
        onSubmit={(e) => {
          e.preventDefault();
          sendReply();
        }}
      >
        <Avatar name={needsProfile ? name : myName} src={needsProfile ? null : myAvatar} />
        <div class="reply-fields">
          {needsProfile && (
            <>
              <input
                type="text"
                aria-label="Your name"
                placeholder="Your name"
                autoComplete="name"
                maxLength={60}
                value={name}
                onInput={(e) => setName(e.currentTarget.value)}
              />
              <input
                type="email"
                aria-label="Your email"
                placeholder="Your email"
                autoComplete="email"
                inputMode="email"
                maxLength={320}
                value={email}
                onInput={(e) => setEmail(e.currentTarget.value)}
              />
            </>
          )}
          <div class="reply-pill">
            <textarea
              aria-label={`Reply to comment ${c.number}`}
              placeholder="Reply"
              rows={1}
              maxLength={5000}
              value={replyBody}
              onInput={(e) => setReplyBody(e.currentTarget.value)}
              onKeyDown={(e) => {
                // Enter sends, Shift+Enter starts a new line.
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                  e.preventDefault();
                  sendReply();
                }
              }}
            />
            <button type="submit" class="send" aria-label="Reply" disabled={busy || !replyBody.trim() || !profileReady}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M8 12.5v-9M4 7l4-4 4 4" />
              </svg>
            </button>
          </div>
        </div>
      </form>
      )}
      {(error || copied) && (
        <div class={error ? 'error' : 'note'} role={error ? 'alert' : 'status'}>
          {error ?? 'Link copied'}
        </div>
      )}
    </section>
  );
}
