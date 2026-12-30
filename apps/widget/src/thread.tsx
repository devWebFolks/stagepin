import { imagesOf, SCREENSHOT, type Attachment } from '@stagepin/shared/attachments';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browserLabel, deviceLabel, osLabel, viewportLabel } from '@stagepin/shared/context';
import type { VideoDTO } from '@stagepin/shared/recordings';
import type { CommentDTO, CommentReplyDTO, InReviewDTO } from '@stagepin/shared/schemas';
import { CloseIcon, ResolveIcon, WorkIcon } from './icons';
import { Avatar } from './avatar';
import { BodyText } from './body-text';
import { useHeight } from './composer';
import { useFocusTrap } from './focus';
import { ScreenMark, type CardActions, type PlacementStatus } from './panel';
import { BAR_HEIGHT, errorMessage, exactTime, isSendShortcut, relativeTime, SEND_SHORTCUT, sendOnShortcut } from './util';
import { FileList } from './file-list';
import { useFiles } from './files';
import { loadRecorder } from './record';
import { looksLikeEmail, type GuestProfile } from './session';
import { WriteField, type LoadPeople } from './write-field';

const WIDTH = 360;
const PIN = 30;
const GAP = 12;
const EDGE = 8;

type Load = (path: string) => Promise<Blob>;

function useImage(path: string, load: Load) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);
    load(path)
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
  }, [path]);
  return { url, failed };
}

/** Pictures of a comment or a reply: one large, several as tiles. */
function Attachments({ list, load }: { list: Attachment[]; load: Load }) {
  const [open, setOpen] = useState<number | null>(null);
  if (list.length === 0) return null;
  return (
    <>
      <div class={list.length > 1 ? 'shots many' : 'shots'}>
        {list.map((item, i) => (
          <Shot key={item.path} item={item} load={load} onOpen={() => setOpen(i)} />
        ))}
      </div>
      {open !== null && <Lightbox list={list} index={open} load={load} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

function Shot({ item, load, onOpen }: { item: Attachment; load: Load; onOpen: () => void }) {
  const { url, failed } = useImage(item.path, load);
  if (failed) return <p class="muted small">{item.label} unavailable</p>;
  if (!url) return <div class="shot placeholder" aria-hidden="true" />;
  return (
    <button type="button" class="shot" aria-label={`Open ${item.label.toLowerCase()} full size`} onClick={onOpen}>
      <img src={url} alt={`${item.label} attached to the comment`} />
    </button>
  );
}

type LightboxProps = { list: Attachment[]; index: number; load: Load; onIndex: (index: number) => void; onClose: () => void };

/** Full-screen view. Closes on Esc, the close button or a click outside the image; arrows step through several. */
function Lightbox({ list, index, load, onIndex, onClose }: LightboxProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  const item = list[index]!;
  const { url, failed } = useImage(item.path, load);
  const step = (by: number) => onIndex((index + by + list.length) % list.length);
  return (
    <div
      ref={ref}
      class="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={item.label}
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (list.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(e.key === 'ArrowLeft' ? -1 : 1);
      }}
    >
      {url && <img src={url} alt={`Full-size ${item.label.toLowerCase()}`} />}
      {failed && <p class="lightbox-note">{item.label} unavailable</p>}
      <div class="lightbox-bar">
        {list.length > 1 && (
          <>
            <button type="button" class="btn" aria-label="Previous image" onClick={() => step(-1)}>
              ←
            </button>
            <span class="lightbox-count" aria-live="polite">
              {index + 1} / {list.length}
            </span>
            <button type="button" class="btn" aria-label="Next image" onClick={() => step(1)}>
              →
            </button>
          </>
        )}
        {url && (
          <a class="btn" href={url} target="_blank" rel="noopener">
            Open in new tab
          </a>
        )}
        <button type="button" class="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/** "In work by Alex · 2h ago": who is on it. */
function InWorkLine({ mark }: { mark: InReviewDTO }) {
  return (
    <span class="in-work" title={exactTime(mark.at)}>
      <WorkIcon size={13} />
      <span>
        In work by {mark.name} · {relativeTime(mark.at)}
      </span>
    </span>
  );
}

/** For the team: where the comment was written, and the automatic screenshot, loaded once this is opened. */
function Details({ comment, load }: { comment: CommentDTO; load: Load }) {
  const [opened, setOpened] = useState(false);
  const ctx = comment.context;
  if (!ctx && !comment.hasScreenshot) return null;
  const rows: [string, string][] = !ctx ? [] : [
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
    <details class="details" onToggle={(e) => e.currentTarget.open && setOpened(true)}>
      <summary>Details</summary>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {opened && comment.hasScreenshot && <Attachments list={[SCREENSHOT]} load={load} />}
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
          setError(errorMessage(err, 'Could not save. Try again.'));
        }
      }}
    >
      <textarea
        aria-label="Edit comment"
        maxLength={5000}
        value={value}
        onInput={(e) => setValue(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (!isSendShortcut(e)) return;
          e.preventDefault();
          if (value.trim()) e.currentTarget.form?.requestSubmit();
        }}
      />
      {error && <div class="error">{error}</div>}
      <div class="row">
        <button type="button" class="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="btn primary" title={`Save (${SEND_SHORTCUT})`} disabled={!value.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

/** A comment's recording; the player comes with record-page.tsx. */
function Video({ video }: { video: VideoDTO }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    loadRecorder().then((r) => box.current && r.show(box.current, video), () => undefined);
  }, [JSON.stringify(video)]);
  return <div ref={box} />;
}

function Reply({ reply, isMember, actions }: { reply: CommentReplyDTO; isMember: boolean; actions: CardActions }) {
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
          <BodyText text={reply.body} mentions={reply.mentions} />
        )}
        <Attachments list={imagesOf(reply)} load={(path) => actions.loadImage(reply.id, path)} />
        <FileList list={reply.files} load={(path) => actions.loadFile(reply.id, path)} />
        {!editing && (reply.mine || isMember) && (
          <div class="actions">
            {reply.mine && (
              <button type="button" class="link" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            <button type="button" class="link" onClick={() => actions.remove(reply)}>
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
  /** Left edge the popover must stay inside: where the open sidebar ends. */
  leftEdge: number;
  isMember: boolean;
  /** A guest who has not given a name and an email yet: the reply asks for them. */
  needsProfile: boolean;
  /** A guest's current (or remembered) name and email, to start the fields with. */
  profile: GuestProfile | null;
  myName: string;
  /** Avatar path of the person writing, when they are a member with a picture. */
  myAvatar?: string | null;
  actions: CardActions;
  loadPeople: LoadPeople;
  onClose: () => void;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * The comment popover next to its pin: the whole thread, the reply field, and the
 * actions on the comment. The sidebar only lists comments; reading and replying happen here.
 */
export function Thread({ comment: c, pin, status, leftEdge, isMember, needsProfile, profile, myName, myAvatar, actions, loadPeople, onClose }: ThreadProps) {
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const files = useFiles();
  const textRef = useRef<HTMLTextAreaElement>(null);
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

  // Beside the pin: to its right when there is room, otherwise to its left. Without a
  // pin on screen (hidden element, lost location) it sits at the top of the free area.
  const width = Math.min(WIDTH, window.innerWidth - 2 * EDGE);
  const height = useHeight(ref, 320);
  const rightEdge = window.innerWidth;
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
  left = clamp(left, leftEdge + EDGE, rightEdge - width - EDGE);
  top = clamp(top, EDGE, window.innerHeight - BAR_HEIGHT - height - EDGE);

  const canDelete = c.mine || isMember;
  return (
    <section
      ref={ref}
      class={`thread${files.dragging ? ' dragging' : ''}`}
      role="dialog"
      aria-label={`Comment ${c.number} thread`}
      tabIndex={-1}
      style={{ left: `${left}px`, top: `${top}px`, width: `${width}px` }}
      {...files.drop}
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
          {isMember && c.status === 'open' && c.inReview !== undefined && (
            <button
              type="button"
              class={`tool${c.inReview ? ' work' : ''}`}
              aria-label="In work"
              aria-pressed={c.inReview !== null}
              title={c.inReview ? 'Back to open' : 'Mark as in work'}
              disabled={busy}
              onClick={() => run(() => actions.setInReview(c, !c.inReview), 'Could not save. Try again.')}
            >
              <WorkIcon />
            </button>
          )}
          <button
            type="button"
            class={`tool${c.status === 'resolved' ? ' done' : ''}`}
            aria-label={c.status === 'open' ? 'Resolve' : 'Reopen'}
            title={c.status === 'open' ? 'Mark as resolved' : 'Reopen'}
            disabled={busy}
            onClick={() => run(() => actions.setStatus(c, c.status === 'open' ? 'resolved' : 'open'), 'Could not save. Try again.')}
          >
            <ResolveIcon />
          </button>
          <button type="button" class="tool" aria-label="Close comment" onClick={onClose}>
            <CloseIcon />
          </button>
          {menu && (
            <div class="menu" role="menu">
              {c.mine && (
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
                  const link = actions.linkTo(c);
                  setMenu(false);
                  setError(null);
                  // Without access to the clipboard (a page on http) there is no such object.
                  Promise.resolve()
                    .then(() => navigator.clipboard.writeText(link))
                    .then(() => setCopied(true))
                    .catch(() => setError(`Could not copy. Here is the link: ${link}`));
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
                    actions.remove(c);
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
                <ScreenMark comment={c} />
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
                // What was said stands under the video, with its times.
                (!c.video || c.video.hasNote) && <BodyText text={c.body} mentions={c.mentions} />
              )}
              {c.video && <Video video={c.video} />}
              {status === 'detached' && <span class="badge">Can't find this spot on the page</span>}
              {c.inReview && <InWorkLine mark={c.inReview} />}
              {c.status === 'resolved' && c.resolvedBy && (
                <span class="resolved-by" title={c.resolvedAt ? exactTime(c.resolvedAt) : undefined}>
                  Resolved by {c.resolvedBy.name}
                  {c.resolvedAt && ` · ${relativeTime(c.resolvedAt)}`}
                </span>
              )}
              <Attachments list={imagesOf(c)} load={(path) => actions.loadImage(c.id, path)} />
              <FileList list={c.files} load={(path) => actions.loadFile(c.id, path)} />
              {isMember && <Details comment={c} load={(path) => actions.loadImage(c.id, path)} />}
            </div>
          </li>
          {c.replies.map((r) => (
            <Reply key={r.id} reply={r} isMember={isMember} actions={actions} />
          ))}
        </ul>
      </div>

      <div class="reply-box" onPaste={files.onPaste}>
        <Avatar name={needsProfile ? name : myName} src={needsProfile ? null : myAvatar} />
        <div class="reply-fields" onKeyDown={sendOnShortcut}>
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
          <WriteField
            label={`Reply to comment ${c.number}`}
            // A guest's reply opens the comment again.
            placeholder={c.status === 'resolved' && !isMember ? 'Not fixed? Reply to reopen' : 'Reply'}
            sendLabel="Reply"
            enterSends
            ready={profileReady}
            textRef={textRef}
            files={files}
            loadPeople={loadPeople}
            draftFor={c.id}
            failed="Could not post. Try again."
            onSend={(written) => actions.reply(c, written, needsProfile ? { name: name.trim(), email: email.trim() } : undefined)}
          />
        </div>
      </div>
      {(error || copied) && (
        <div class={error ? 'error' : 'note'} role={error ? 'alert' : 'status'}>
          {error ?? 'Link copied'}
        </div>
      )}
    </section>
  );
}
