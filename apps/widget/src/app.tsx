import { avatarColor, initial } from './initial';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BRAND } from '@stagepin/shared/brand';
import { captureAnchor, isRenderedElement, type Anchor } from '@stagepin/shared/anchor';
import type { CommentDTO, CommentReplyDTO } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';
import { captureViewport } from './auto-capture';
import { Composer } from './composer';
import { captureContext } from './context';
import { useFrameTick, useResolvedAnchors } from './hooks';
import { prepareScreenshot } from './image';
import { Panel, type CardActions, type PlacementStatus, type Scope, type Tab } from './panel';
import type { Session } from './session';
import { Thread } from './thread';
import { currentPageUrl, PIN_HASH, pinHash } from './util';

type Mode = 'browse' | 'comment';
/** Keep in step with `.panel { width }` in styles.ts. */
const PANEL_WIDTH = 300;
type Draft = { anchor: Anchor; element: Element; x: number; y: number; key: number };
type Placement = { status: 'visible'; x: number; y: number } | { status: 'hidden' | 'detached' };

type Props = {
  api: WidgetApi;
  host: HTMLElement;
  session: Session;
  initialComments: CommentDTO[];
  onSessionChange: (session: Session) => void;
};

function rectStyle(el: Element) {
  const r = el.getBoundingClientRect();
  return { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` };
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

function place(comment: CommentDTO, element: Element | undefined): Placement {
  if (!element) return { status: 'detached' };
  if (!isRenderedElement(element)) return { status: 'hidden' };
  const r = element.getBoundingClientRect();
  return { status: 'visible', x: r.left + comment.anchor.offset.x * r.width, y: r.top + comment.anchor.offset.y * r.height };
}

// ---- list updates shared by "this page" and "all pages" ----

function replaceRoot(list: CommentDTO[], updated: CommentDTO): CommentDTO[] {
  return list.map((c) => (c.id === updated.id ? updated : c));
}

function upsertReply(list: CommentDTO[], reply: CommentReplyDTO): CommentDTO[] {
  return list.map((c) => {
    if (c.id !== reply.parentId) return c;
    const exists = c.replies.some((r) => r.id === reply.id);
    return { ...c, replies: exists ? c.replies.map((r) => (r.id === reply.id ? reply : r)) : [...c.replies, reply] };
  });
}

function removeAny(list: CommentDTO[], id: string): CommentDTO[] {
  return list.filter((c) => c.id !== id).map((c) => (c.replies.some((r) => r.id === id) ? { ...c, replies: c.replies.filter((r) => r.id !== id) } : c));
}

export function App({ api, host, session: initialSession, initialComments, onSessionChange }: Props) {
  const [session, setSession] = useState(initialSession);
  const [comments, setComments] = useState(initialComments);
  const [all, setAll] = useState<CommentDTO[] | null>(null);
  const [mode, setMode] = useState<Mode>('browse');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hoverEl, setHoverEl] = useState<Element | null>(null);
  const [flash, setFlash] = useState<{ el: Element; key: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('active');
  const [scope, setScope] = useState<Scope>('page');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Review token for shareable comment links: undefined until asked for, null when there is none.
  const shareToken = useRef<string | null | undefined>(undefined);

  useFrameTick();
  const resolved = useResolvedAnchors(comments);
  const isMember = session.kind === 'member';
  const needsName = session.kind === 'guest' && !session.displayName;

  const placements = new Map(comments.map((c) => [c.id, place(c, resolved.get(c.id)?.element)]));
  const openOnPage = comments.filter((c) => c.status === 'open');
  const showResolvedPins = panelOpen && tab === 'resolved' && scope === 'page';
  const pinned = comments.filter((c) => c.status === 'open' || showResolvedPins || c.id === selectedId);
  // The thread popover belongs to a comment of this page; the composer takes its place.
  const openComment = draft ? undefined : comments.find((c) => c.id === selectedId);
  const openPlacement = openComment ? placements.get(openComment.id) : undefined;
  // The name this person has commented under, for the avatar next to the reply field.
  const myName =
    session.displayName ||
    comments.flatMap((c) => [c, ...c.replies]).find((m) => m.mine)?.authorName ||
    'You';
  const panelWidth = panelOpen && window.innerWidth >= 480 ? PANEL_WIDTH : 0;

  const source = scope === 'page' ? comments : (all ?? []);
  const listed = source.filter((c) => (tab === 'active' ? c.status === 'open' : c.status === 'resolved'));
  const counts = {
    active: source.filter((c) => c.status === 'open').length,
    resolved: source.filter((c) => c.status === 'resolved').length,
  };

  const update = (fn: (list: CommentDTO[]) => CommentDTO[]) => {
    setComments(fn);
    setAll((prev) => (prev ? fn(prev) : prev));
  };

  const focusElement = (c: CommentDTO) => {
    // An element that is not rendered right now (an inactive slide or tab, hidden at
    // this breakpoint) still has a place on the page: go to its nearest visible ancestor.
    let el: Element | null = resolved.get(c.id)?.element ?? null;
    while (el && !isRenderedElement(el)) el = el.parentElement;
    if (!el || el === document.body || el === document.documentElement) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlash({ el, key: Date.now() });
  };

  const openThread = (c: CommentDTO) => {
    setPanelOpen(true);
    setTab(c.status === 'open' ? 'active' : 'resolved');
    setSelectedId(c.id);
  };

  // Arriving from another page through page_url#stagepin-<number>.
  useEffect(() => {
    const number = Number(PIN_HASH.exec(location.hash)?.[1]);
    const target = number ? initialComments.find((c) => c.number === number) : undefined;
    if (!target) return;
    openThread(target);
    requestAnimationFrame(() => focusElement(target));
  }, []);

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

  // "All pages" fetches comments across pages each time it is opened.
  useEffect(() => {
    if (!panelOpen || scope !== 'all') return;
    let alive = true;
    setAll(null);
    api
      .listAll()
      .then((res) => alive && setAll(res.comments))
      .catch(() => alive && setAll([]));
    return () => {
      alive = false;
    };
  }, [panelOpen, scope]);

  const ensureName = async (name?: string) => {
    if (name === undefined) return;
    const me = await api.updateGuest(name);
    const next: Session = { ...session, displayName: me.displayName };
    setSession(next);
    onSessionChange(next);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setHoverEl(null);
    if (next === 'browse') setDraft(null);
  };

  const actions: CardActions = {
    select: (c) => {
      setSelectedId(c.id);
      if (c.pagePath === location.pathname) focusElement(c);
      else location.assign(c.pageUrl + pinHash(c.number));
    },
    setStatus: async (c, status) => {
      const res = await api.updateComment(c.id, { status });
      if ('comment' in res) update((list) => replaceRoot(list, res.comment));
      // Like Figma: a resolved comment leaves the canvas, so its popover closes.
      if (status === 'resolved' && c.id === selectedId) setSelectedId(null);
    },
    editBody: async (id, body) => {
      const res = await api.updateComment(id, { body });
      if ('comment' in res) update((list) => replaceRoot(list, res.comment));
      else update((list) => upsertReply(list, res.reply));
    },
    remove: async (id) => {
      await api.deleteComment(id);
      update((list) => removeAny(list, id));
      if (id === selectedId) setSelectedId(null);
    },
    reply: async (c, body, name) => {
      await ensureName(name);
      const { reply } = await api.reply({ parentId: c.id, pageUrl: c.pageUrl, body, context: captureContext() });
      update((list) => upsertReply(list, reply));
    },
    screenshot: (id) => api.screenshot(id),
    prepareLink: () => {
      if (shareToken.current !== undefined) return;
      shareToken.current = null;
      api
        .shareToken()
        .then((token) => {
          shareToken.current = token;
        })
        .catch(() => {
          // Without a token the link still points at the comment for people who have access.
        });
    },
    linkTo: (c) => {
      const url = new URL(c.pageUrl);
      if (shareToken.current) url.searchParams.set('review', shareToken.current);
      return url.toString() + pinHash(c.number);
    },
  };

  const statusOf = (c: CommentDTO): PlacementStatus =>
    c.pagePath !== location.pathname ? 'elsewhere' : (placements.get(c.id)?.status ?? 'detached');

  return (
    <>
      {mode === 'comment' && (
        <div
          class="capture"
          aria-hidden="true"
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse') setHoverEl(pickElement(host, e.clientX, e.clientY));
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const el = pickElement(host, e.clientX, e.clientY);
            if (!el) return;
            setHoverEl(null);
            setSelectedId(null);
            setDraft({
              anchor: captureAnchor(el, { clientX: e.clientX, clientY: e.clientY }),
              element: el,
              x: e.clientX,
              y: e.clientY,
              key: Date.now(),
            });
          }}
        />
      )}
      {hoverEl && !draft && <div class="outline" style={rectStyle(hoverEl)} />}
      {draft && <div class="outline" style={rectStyle(draft.element)} />}
      {flash && <div key={flash.key} class="outline flash" style={rectStyle(flash.el)} />}

      <div class="pins">
        {pinned.map((c) => {
          const p = placements.get(c.id);
          if (!p || p.status !== 'visible') return null;
          return (
            <button
              key={c.id}
              type="button"
              class={`pin${c.status === 'resolved' ? ' resolved' : ''}${c.id === selectedId ? ' selected' : ''}`}
              data-pin-number={c.number}
              aria-label={`Comment ${c.number} by ${c.authorName}`}
              style={{ transform: `translate(${p.x}px, ${p.y}px)`, background: avatarColor(c.authorName) }}
              aria-expanded={c.id === selectedId}
              onClick={() => setSelectedId(c.id === selectedId ? null : c.id)}
            >
              {initial(c.authorName)}
            </button>
          );
        })}
      </div>

      {draft && (
        <Composer
          draft={draft}
          host={host}
          needsName={needsName}
          onCancel={() => setDraft(null)}
          onSubmit={async ({ body, name, image, autoScreenshot }) => {
            await ensureName(name);
            const screenshotPath = image ? (await api.upload(await prepareScreenshot(image))).screenshotPath : undefined;
            let { comment } = await api.createComment({
              pageUrl: currentPageUrl(),
              body,
              anchor: draft.anchor,
              context: captureContext(),
              ...(screenshotPath ? { screenshotPath } : {}),
            });
            if (autoScreenshot) {
              // Screenshots carry no pins, only the outline of the commented element.
              // A failed capture must not lose the comment.
              try {
                const shot = await prepareScreenshot(await captureViewport(host, draft.element));
                const res = await api.updateComment(comment.id, { screenshotPath: (await api.upload(shot)).screenshotPath });
                if ('comment' in res) comment = res.comment;
              } catch (err) {
                console.warn('[stagepin] automatic screenshot failed', err);
              }
            }
            update((list) => [...list, comment]);
            setDraft(null);
          }}
        />
      )}

      {panelOpen && (
        <Panel
          comments={listed}
          tab={tab}
          scope={scope}
          counts={counts}
          isMember={isMember}
          selectedId={selectedId}
          statusOf={statusOf}
          actions={actions}
          loading={scope === 'all' && all === null}
          onTab={setTab}
          onScope={setScope}
          onClose={() => setPanelOpen(false)}
        />
      )}

      {openComment && (
        <Thread
          key={openComment.id}
          comment={openComment}
          pin={openPlacement?.status === 'visible' ? { x: openPlacement.x, y: openPlacement.y } : null}
          status={openPlacement?.status ?? 'detached'}
          rightEdge={window.innerWidth - panelWidth}
          isMember={isMember}
          needsName={needsName}
          myName={myName}
          actions={actions}
          onClose={() => setSelectedId(null)}
        />
      )}

      <div class="toolbar" role="toolbar" aria-label={BRAND.name}>
        <div class="seg" role="group" aria-label="Mode">
          <button type="button" aria-pressed={mode === 'browse'} onClick={() => switchMode('browse')}>
            Browse
          </button>
          <button type="button" aria-pressed={mode === 'comment'} onClick={() => switchMode('comment')}>
            Comment
          </button>
        </div>
        {/* The count of open comments sits on the corner of Comment; clicking it opens the list. */}
        <button
          type="button"
          class={`tb-count${openOnPage.length === 0 ? ' none' : ''}`}
          aria-label={`Comments panel, ${openOnPage.length} open`}
          title="Show all comments"
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen((v) => !v)}
        >
          {openOnPage.length > 99 ? '99+' : openOnPage.length}
        </button>
      </div>
    </>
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
