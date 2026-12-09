import { useEffect, useRef, useState } from 'preact/hooks';
import { BRAND } from '@stagepin/shared/brand';
import { captureAnchor, isRenderedElement, type Anchor } from '@stagepin/shared/anchor';
import type { CommentDTO } from '@stagepin/shared/schemas';
import { WidgetApiError, type WidgetApi } from './api';
import { useFrameTick, useResolvedAnchors } from './hooks';
import type { Session } from './session';

type Mode = 'browse' | 'comment';
type Draft = { anchor: Anchor; element: Element; x: number; y: number };
type Placement = { status: 'visible'; element: Element; x: number; y: number } | { status: 'hidden' | 'detached' };

type Props = {
  api: WidgetApi;
  host: HTMLElement;
  session: Session;
  initialComments: CommentDTO[];
  onSessionChange: (session: Session) => void;
};

const COMPOSER_WIDTH = 320;
const COMPOSER_HEIGHT = 230;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function rectStyle(el: Element) {
  const r = el.getBoundingClientRect();
  return { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` };
}

function relativeTime(iso: string): string {
  const seconds = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
}

function currentPageUrl(): string {
  return location.origin + location.pathname + location.search;
}

/** Topmost host-page element under a point, skipping the widget, html and body. */
function pickElement(host: HTMLElement, x: number, y: number): Element | null {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === host || host.contains(el)) continue;
    if (el === document.documentElement || el === document.body) return null;
    return el;
  }
  return null;
}

function placeComment(comment: CommentDTO, element: Element | undefined): Placement {
  if (!element) return { status: 'detached' };
  if (!isRenderedElement(element)) return { status: 'hidden' };
  const r = element.getBoundingClientRect();
  return {
    status: 'visible',
    element,
    x: r.left + comment.anchor.offset.x * r.width,
    y: r.top + comment.anchor.offset.y * r.height,
  };
}

export function App({ api, host, session: initialSession, initialComments, onSessionChange }: Props) {
  const [session, setSession] = useState(initialSession);
  const [comments, setComments] = useState(initialComments);
  const [mode, setMode] = useState<Mode>('browse');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hoverEl, setHoverEl] = useState<Element | null>(null);
  const [flashEl, setFlashEl] = useState<{ el: Element; key: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useFrameTick();
  const resolved = useResolvedAnchors(comments);

  const open = comments.filter((c) => c.status === 'open');
  const placements = new Map(open.map((c) => [c.id, placeComment(c, resolved.get(c.id)?.element)]));

  // Esc leaves the composer first, then Comment mode. The listener only exists in Comment mode.
  useEffect(() => {
    if (mode !== 'comment') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (draft) setDraft(null);
      else setMode('browse');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, draft]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setHoverEl(null);
    if (next === 'browse') setDraft(null);
  };

  const onCapturePointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return; // no hover outline on touch
    setHoverEl(pickElement(host, e.clientX, e.clientY));
  };

  const onCaptureClick = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = pickElement(host, e.clientX, e.clientY);
    if (!el) return;
    setHoverEl(null);
    setDraft({ anchor: captureAnchor(el, { clientX: e.clientX, clientY: e.clientY }), element: el, x: e.clientX, y: e.clientY });
  };

  const focusComment = (comment: CommentDTO) => {
    const el = resolved.get(comment.id)?.element;
    if (!el || !isRenderedElement(el)) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlashEl({ el, key: Date.now() });
  };

  return (
    <>
      {mode === 'comment' && (
        <div class="capture" onPointerMove={onCapturePointerMove} onClick={onCaptureClick} aria-hidden="true" />
      )}
      {hoverEl && !draft && <div class="outline" style={rectStyle(hoverEl)} />}
      {draft && <div class="outline" style={rectStyle(draft.element)} />}
      {flashEl && <div key={flashEl.key} class="outline flash" style={rectStyle(flashEl.el)} />}

      <div class="pins">
        {open.map((c) => {
          const p = placements.get(c.id);
          if (!p || p.status !== 'visible') return null;
          return (
            <button
              key={c.id}
              type="button"
              class="pin"
              data-pin-number={c.number}
              aria-label={`Comment ${c.number} by ${c.authorName}`}
              style={{ transform: `translate(${p.x}px, ${p.y}px)` }}
              onClick={() => setPanelOpen(true)}
            >
              {c.number}
            </button>
          );
        })}
      </div>

      {draft && (
        <Composer
          draft={draft}
          needsName={session.kind === 'guest' && !session.displayName}
          onCancel={() => setDraft(null)}
          onSubmit={async (body, name) => {
            if (name !== undefined) {
              // First comment of a guest: save the display name, then the comment.
              const me = await api.updateGuest(name);
              const next: Session = { ...session, displayName: me.displayName };
              setSession(next);
              onSessionChange(next);
            }
            const { comment } = await api.createComment({ pageUrl: currentPageUrl(), body, anchor: draft.anchor });
            setComments((list) => [...list, comment]);
            setDraft(null);
          }}
        />
      )}

      {panelOpen && (
        <Panel
          comments={open}
          placements={placements}
          onClose={() => setPanelOpen(false)}
          onSelect={focusComment}
        />
      )}

      {collapsed ? (
        <button
          type="button"
          class="launcher"
          aria-label={`Show ${BRAND.name} toolbar, ${open.length} open comments`}
          onClick={() => setCollapsed(false)}
        >
          {open.length}
        </button>
      ) : (
        <div class="toolbar" role="toolbar" aria-label={BRAND.name}>
          <div class="seg" role="group" aria-label="Mode">
            <button type="button" aria-pressed={mode === 'browse'} onClick={() => switchMode('browse')}>
              Browse
            </button>
            <button type="button" aria-pressed={mode === 'comment'} onClick={() => switchMode('comment')}>
              Comment
            </button>
          </div>
          <button
            type="button"
            class="tb"
            aria-label={`Comments panel, ${open.length} open`}
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen((v) => !v)}
          >
            <span class="count">{open.length}</span>
          </button>
          <button type="button" class="tb" aria-label="Collapse toolbar" onClick={() => setCollapsed(true)}>
            ×
          </button>
        </div>
      )}
    </>
  );
}

type ComposerProps = {
  draft: Draft;
  needsName: boolean;
  onCancel: () => void;
  onSubmit: (body: string, name?: string) => Promise<void>;
};

function Composer({ draft, needsName, onCancel, onSubmit }: ComposerProps) {
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (needsName ? nameRef.current : textRef.current)?.focus({ preventScroll: true });
  }, [draft, needsName]);

  const left = clamp(draft.x + 12, 8, window.innerWidth - Math.min(COMPOSER_WIDTH, window.innerWidth - 16) - 8);
  const top = clamp(draft.y + 12, 8, window.innerHeight - COMPOSER_HEIGHT - 8);

  const submit = async (e: Event) => {
    e.preventDefault();
    const text = body.trim();
    const displayName = name.trim();
    if (!text || busy || (needsName && !displayName)) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(text, needsName ? displayName : undefined);
    } catch (err) {
      setError(err instanceof WidgetApiError && err.code !== 'network' ? err.message : 'Could not save the comment');
      setBusy(false);
    }
  };

  return (
    <form class="composer" style={{ left: `${left}px`, top: `${top}px` }} onSubmit={submit}>
      {needsName && (
        <label class="field">
          <span>Your name</span>
          <input
            ref={nameRef}
            type="text"
            autoComplete="name"
            maxLength={60}
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </label>
      )}
      <textarea
        ref={textRef}
        aria-label="Comment"
        placeholder="Leave a comment"
        maxLength={5000}
        value={body}
        onInput={(e) => setBody(e.currentTarget.value)}
      />
      {error && (
        <div class="error" role="alert">
          {error}
        </div>
      )}
      <div class="row">
        <button type="button" class="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="btn primary" disabled={busy || body.trim().length === 0 || (needsName && name.trim().length === 0)}>
          Post
        </button>
      </div>
    </form>
  );
}

type PanelProps = {
  comments: CommentDTO[];
  placements: Map<string, Placement>;
  onClose: () => void;
  onSelect: (comment: CommentDTO) => void;
};

function Panel({ comments, placements, onClose, onSelect }: PanelProps) {
  return (
    <aside class="panel" aria-label="Comments">
      <header>
        <span>Comments on this page</span>
        <button type="button" class="btn" aria-label="Close comments panel" onClick={onClose}>
          ×
        </button>
      </header>
      {comments.length === 0 ? (
        <p class="empty">No open comments on this page.</p>
      ) : (
        <ol>
          {comments.map((c) => {
            const status = placements.get(c.id)?.status;
            return (
              <li key={c.id}>
                <button type="button" class="card" onClick={() => onSelect(c)}>
                  <span class="meta">
                    <span class="num">{c.number}</span>
                    <span class="author">{c.authorName}</span>
                    <span>{relativeTime(c.createdAt)}</span>
                  </span>
                  <span class="body">{c.body}</span>
                  {status === 'hidden' && <span class="badge">Hidden at this viewport</span>}
                  {status === 'detached' && <span class="badge">Location not found</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}

/** Shown with ?stagepin=signin when there is no session: lets a member open the sign-in popup. */
export function SignInPrompt({ onSignIn }: { onSignIn: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div class="toolbar" role="toolbar" aria-label={BRAND.name}>
      <button
        type="button"
        class="btn primary"
        onClick={() => {
          setError(null);
          onSignIn().catch(() => setError('Sign-in did not finish'));
        }}
      >
        Sign in to {BRAND.name}
      </button>
      {error && (
        <span class="error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
