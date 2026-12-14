import { avatarColor, initial } from './initial';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BRAND } from '@stagepin/shared/brand';
import { captureAnchor, isRenderedElement, type Anchor } from '@stagepin/shared/anchor';
import type { CommentDTO, CommentReplyDTO, RoundApproval, WidgetVersionsResponse } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';
import { ApproveDialog } from './approve';
import { captureViewport } from './auto-capture';
import { Avatar, avatarSrc } from './avatar';
import { Composer } from './composer';
import { captureContext } from './context';
import { useFrameTick, useResolvedAnchors } from './hooks';
import { prepareScreenshot } from './image';
import { Panel, type CardActions, type PlacementStatus, type Scope, type Tab } from './panel';
import { finishHint, hintDone } from './onboarding';
import type { KnownMember, Session } from './session';
import { Thread } from './thread';
import { currentPageUrl, PIN_HASH, pinHash } from './util';

type Mode = 'browse' | 'comment';
/** Comment mode survives reloads and page changes within the tab. */
const MODE_KEY = `${BRAND.slug}:comment-mode`;
/** Below this width the sidebar is a sheet over the page, so it never opens by itself. */
const SHEET_BREAKPOINT = 480;

function storedMode(): Mode {
  try {
    return window.sessionStorage.getItem(MODE_KEY) === '1' ? 'comment' : 'browse';
  } catch {
    return 'browse';
  }
}

function storeMode(mode: Mode) {
  try {
    if (mode === 'comment') window.sessionStorage.setItem(MODE_KEY, '1');
    else window.sessionStorage.removeItem(MODE_KEY);
  } catch {
    // Storage can be blocked; the mode then lasts until the page changes.
  }
}

const wideEnoughForSidebar = () => window.innerWidth >= SHEET_BREAKPOINT;
/** Keep in step with `.panel { width }` in styles.ts. */
const PANEL_WIDTH = 340;
/** Text up to this tall gets its pin on the corner, so the bubble does not cover the words. */
const CORNER_MAX_HEIGHT = 240;
/** How far the pin's tip sits inside that corner, and how far apart pins on one element are. */
const CORNER_INSET = 6;
const PIN_STEP = 24;
const PIN_SIZE = 30;
type Draft = { anchor: Anchor; element: Element; x: number; y: number; key: number };
type Placement = { status: 'visible'; x: number; y: number } | { status: 'hidden' | 'detached' };

type Props = {
  api: WidgetApi;
  host: HTMLElement;
  session: Session;
  initialComments: CommentDTO[];
  onSessionChange: (session: Session) => void;
  /** Members: every version, newest first. Guests: the current one and their approval of it. */
  versions: WidgetVersionsResponse | null;
  /** The earlier version on screen, or null for the current one. */
  viewing: number | null;
  onVersion: (number: number) => void;
  onApproval: (approval: RoundApproval) => void;
  /** A guest who has just arrived by the review link: start in Comment mode. */
  firstRun: boolean;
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

/** Media and large blocks keep the pin on the clicked spot: there the exact place matters. */
function pinsToCorner(comment: CommentDTO, rect: DOMRect): boolean {
  return comment.anchor.text !== '' && rect.height <= CORNER_MAX_HEIGHT;
}

/**
 * Where the comment's pin tip goes in the viewport: the top right corner of the element,
 * or the clicked spot. `taken` counts the pins already on each element's corner.
 */
function place(comment: CommentDTO, element: Element | undefined, taken: Map<Element, number>): Placement {
  if (!element) return { status: 'detached' };
  if (!isRenderedElement(element)) return { status: 'hidden' };
  const r = element.getBoundingClientRect();
  if (pinsToCorner(comment, r)) {
    const index = taken.get(element) ?? 0;
    taken.set(element, index + 1);
    // Kept on the screen next to the right edge, and below the top edge of the document.
    const x = Math.min(r.right - CORNER_INSET, document.documentElement.clientWidth - PIN_SIZE - 4) - index * PIN_STEP;
    const y = Math.max(r.top + CORNER_INSET, PIN_SIZE + 2 - window.scrollY);
    return { status: 'visible', x: Math.max(x, r.left), y };
  }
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

export function App({ api, host, session: initialSession, initialComments, onSessionChange, versions, viewing, onVersion, onApproval, firstRun }: Props) {
  // An earlier round is a record of a past round: it can be read, not changed.
  const readOnly = viewing !== null;
  const viewingName = versions?.versions.find((v) => v.number === viewing)?.name ?? `Round ${viewing}`;
  const round = versions?.versions.find((v) => v.number === versions.current);
  const [approval, setApproval] = useState(versions?.approval);
  const [approving, setApproving] = useState(false);
  const [session, setSession] = useState(initialSession);
  const [comments, setComments] = useState(initialComments);
  const [all, setAll] = useState<CommentDTO[] | null>(null);
  const [mode, setMode] = useState<Mode>(() => {
    if (firstRun) storeMode('comment');
    return storedMode();
  });
  const [hint, setHint] = useState(() => initialSession.kind === 'guest' && !hintDone());
  const hintRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hoverEl, setHoverEl] = useState<Element | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ el: Element; key: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(
    () => storedMode() === 'comment' && wideEnoughForSidebar() && !(firstRun && initialComments.length === 0),
  );
  // What is left in an earlier version was resolved in it, so that list opens first.
  const [tab, setTab] = useState<Tab>(readOnly ? 'resolved' : 'active');
  const [scope, setScope] = useState<Scope>('page');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Review token for shareable comment links: undefined until asked for, null when there is none.
  const shareToken = useRef<string | null | undefined>(undefined);

  useFrameTick();
  const resolved = useResolvedAnchors(comments);
  const isMember = session.kind === 'member';
  const needsName = session.kind === 'guest' && !session.displayName;

  const openOnPage = comments.filter((c) => c.status === 'open');
  const showResolvedPins = panelOpen && tab === 'resolved' && scope === 'page';
  // Outside Comment mode the page is shown clean: no pins, no sidebar, only the switch.
  const commenting = mode === 'comment';
  const pinned = !commenting
    ? []
    : readOnly
      ? comments
      : comments.filter((c) => c.status === 'open' || showResolvedPins || c.id === selectedId);
  const taken = new Map<Element, number>();
  const placed = (c: CommentDTO) => [c.id, place(c, resolved.get(c.id)?.element, taken)] as const;
  // Pins on the page first, so comments without one leave no gap in a row of pins.
  const placements = new Map([...pinned.map(placed), ...comments.filter((c) => !pinned.includes(c)).map(placed)]);
  // The thread popover belongs to a comment of this page; the composer takes its place.
  const openComment = draft ? undefined : comments.find((c) => c.id === selectedId);
  const openPlacement = openComment ? placements.get(openComment.id) : undefined;
  // The name this person has commented under, for the avatar next to the reply field.
  const myName =
    session.displayName ||
    comments.flatMap((c) => [c, ...c.replies]).find((m) => m.mine)?.authorName ||
    'You';
  const myAvatar =
    session.avatarUrl ?? comments.flatMap((c) => [c, ...c.replies]).find((m) => m.mine)?.authorAvatar ?? null;
  const panelWidth = panelOpen && wideEnoughForSidebar() ? PANEL_WIDTH : 0;

  const source = scope === 'page' ? comments : (all ?? []);
  const listed = source.filter((c) => (tab === 'active' ? c.status === 'open' : c.status === 'resolved'));
  // Only for a card that is still in the list: it may have been resolved away under the pointer.
  const highlightedEl = panelOpen && highlighted && listed.some((c) => c.id === highlighted) ? resolved.get(highlighted)?.element : undefined;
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
    setMode('comment');
    storeMode('comment');
    setPanelOpen(true);
    setTab(c.status === 'open' ? 'active' : 'resolved');
    setSelectedId(c.id);
  };

  // Screenshots are shown in the list and in the thread: each is fetched once.
  const shots = useRef(new Map<string, Promise<Blob>>());
  const screenshot = (id: string) => {
    const known = shots.current.get(id);
    if (known) return known;
    const loading = api.screenshot(id);
    shots.current.set(id, loading);
    loading.catch(() => shots.current.delete(id));
    return loading;
  };

  const endHint = () => {
    if (!hint) return;
    finishHint();
    setHint(false);
  };

  // Closing the sidebar hands focus to its handle, so the keyboard can bring it back.
  const edgeTab = useRef<HTMLButtonElement>(null);
  const wasPanelOpen = useRef(panelOpen);
  useEffect(() => {
    if (wasPanelOpen.current && !panelOpen) edgeTab.current?.focus({ preventScroll: true });
    wasPanelOpen.current = panelOpen;
  }, [panelOpen]);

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
      if (draft) {
        e.preventDefault();
        setDraft(null);
        return;
      }
      // The sidebar, a thread and the lightbox close themselves on Esc.
      if (e.composedPath().includes(host)) return;
      e.preventDefault();
      switchMode('browse');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, draft, hint]);

  // C turns Comment mode on and off, as in Figma, unless someone is typing. Read through
  // a ref, so quick presses always act on the mode that is on screen.
  const toolbar = useRef<HTMLDivElement>(null);
  const onShortcut = useRef<(e: KeyboardEvent) => void>(() => undefined);
  onShortcut.current = (e) => {
    if (e.key.toLowerCase() !== 'c' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented || draft || approving) return;
    const from = e.composedPath()[0];
    if (from instanceof HTMLElement && (from.isContentEditable || from.closest('input, textarea, select'))) return;
    // The widget's shadow root is closed, so its own fields never show up in the event's path.
    const shadow = toolbar.current?.getRootNode();
    if (shadow instanceof ShadowRoot && shadow.activeElement?.matches('input, textarea, select')) return;
    switchMode(commenting ? 'browse' : 'comment');
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  const keepApproval = (next: RoundApproval) => {
    setApproval(next);
    onApproval(next);
  };

  const openApproval = () => {
    setDraft(null);
    setSelectedId(null);
    setApproving(true);
    // Comments may have been added or resolved since the page loaded.
    api
      .versions()
      .then((fresh) => fresh.approval && fresh.current === round?.number && keepApproval(fresh.approval))
      .catch(() => undefined);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    storeMode(next);
    setHoverEl(null);
    setHighlighted(null);
    if (next === 'browse') {
      endHint();
      setDraft(null);
      setSelectedId(null);
      setPanelOpen(false);
    } else if (wideEnoughForSidebar()) {
      // Turning the mode on shows the comments straight away.
      setPanelOpen(true);
    }
  };

  const actions: CardActions = {
    select: (c) => {
      setSelectedId(c.id);
      if (c.pagePath === location.pathname) focusElement(c);
      else location.assign(c.pageUrl + pinHash(c.number));
    },
    highlight: (c) => setHighlighted(c?.id ?? null),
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
    screenshot,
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
      {mode === 'comment' && !readOnly && (
        <div
          class="capture"
          aria-hidden="true"
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse') return;
            // Moved directly: the hint follows the cursor without a render per move.
            if (hintRef.current) {
              hintRef.current.classList.add('following');
              hintRef.current.style.transform = `translate(${e.clientX + 20}px, ${e.clientY + 12}px)`;
            }
            setHoverEl(pickElement(host, e.clientX, e.clientY));
          }}
          onPointerLeave={() => setHoverEl(null)}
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
      {highlightedEl && isRenderedElement(highlightedEl) && !draft && <div class="outline" style={rectStyle(highlightedEl)} />}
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
              {avatarSrc(c.authorAvatar) ? <PinAvatar comment={c} /> : initial(c.authorName)}
            </button>
          );
        })}
      </div>

      {hint && commenting && !readOnly && !draft && !openComment && (
        <div ref={hintRef} class="hint" role="status">
          Click anything to leave a comment
        </div>
      )}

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
            endHint();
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
          isMember={isMember && !readOnly}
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
          readOnly={readOnly}
          needsName={needsName}
          myName={myName}
          myAvatar={myAvatar}
          actions={actions}
          onClose={() => setSelectedId(null)}
        />
      )}

      {commenting && !panelOpen && (
        // The sidebar's handle on the right edge: it brings the list back after it was closed.
        <button
          type="button"
          ref={edgeTab}
          class="edge-tab"
          aria-label={`Show comments, ${openOnPage.length} open`}
          title="Show comments"
          onClick={() => setPanelOpen(true)}
        >
          <ChevronIcon />
          <CommentIcon />
          {openOnPage.length > 0 && <span class="edge-count">{openOnPage.length > 99 ? '99+' : openOnPage.length}</span>}
        </button>
      )}

      {readOnly && (
        <div class="old-version" role="status">
          <span>
            Viewing <strong>{viewingName}</strong>, read only
          </span>
          <button type="button" class="btn" onClick={() => versions && onVersion(versions.current)}>
            Back to current
          </button>
        </div>
      )}

      {/* Always in the centre of the screen: it must not move when the sidebar opens. */}
      <div ref={toolbar} class="toolbar" role="toolbar" aria-label={BRAND.name}>
        {versions && versions.versions.length > 1 && (
          <select
            class="version-select"
            aria-label="Round"
            title="Earlier rounds are read only"
            value={String(viewing ?? versions.current)}
            onChange={(e) => {
              // Looking back means looking at the pins, so the mode comes on with it.
              storeMode('comment');
              onVersion(Number(e.currentTarget.value));
            }}
          >
            {versions.versions.map((v) => (
              <option key={v.number} value={String(v.number)}>
                {v.number === versions.current ? `${v.name} (current)` : v.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          class="mode-switch"
          role="switch"
          aria-checked={commenting}
          aria-label="Comment mode"
          title={commenting ? 'Turn off to browse the page (C)' : 'Turn on to see and leave comments (C)'}
          onClick={() => switchMode(commenting ? 'browse' : 'comment')}
        >
          <span class="mode-icon">
            <CommentIcon />
            {/* Open comments on this page, as a badge on the icon's corner. */}
            {openOnPage.length > 0 && (
              <span class="mode-count" title={`${openOnPage.length} open on this page`}>
                {openOnPage.length > 99 ? '99+' : openOnPage.length}
              </span>
            )}
          </span>
          <span class="mode-label">Comment mode</span>
          <span class="track" aria-hidden="true">
            <span class="thumb" />
          </span>
        </button>
        {session.kind === 'guest' && round && approval && (
          <button type="button" class={`approve-button${approval.approvedAt ? ' done' : ''}`} aria-haspopup="dialog" onClick={openApproval}>
            {approval.approvedAt ? (
              <>
                <CheckIcon />
                Approved
              </>
            ) : (
              'Approve round'
            )}
          </button>
        )}
      </div>

      {approving && round && approval && (
        <ApproveDialog
          roundName={round.name}
          approval={approval}
          needsName={needsName}
          onSubmit={async (approved, name) => {
            await ensureName(name);
            keepApproval(await api.setApproval(round.number, approved));
          }}
          onClose={() => setApproving(false)}
        />
      )}
    </>
  );
}

function CommentIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
      <path d="M2.5 3.5h11v7.5H7.2L4.5 13.5V11h-2z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M10 3.5L5.5 8l4.5 4.5" />
    </svg>
  );
}

/** A member's picture inside a pin; falls back to the letter if it fails to load. */
function PinAvatar({ comment: c }: { comment: CommentDTO }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{initial(c.authorName)}</>;
  return <img class="pin-avatar" src={avatarSrc(c.authorAvatar) ?? ''} alt="" onError={() => setFailed(true)} />;
}

/**
 * Shown with ?stagepin=signin when there is no session: lets a member open the sign-in popup.
 * With a known member (from the dashboard link or an earlier sign-in here) it reads
 * "Continue as <name>" with their avatar.
 */
export function SignInPrompt({ onSignIn, member }: { onSignIn: () => Promise<void>; member: KnownMember | null }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div class="signin-cta">
      <button
        type="button"
        class="signin-button"
        onClick={() => {
          setError(null);
          onSignIn().catch(() => setError('Sign-in did not finish'));
        }}
      >
        {member && <Avatar name={member.name} src={member.avatarUrl} />}
        {member ? `Continue as ${member.name}` : `Sign in to ${BRAND.name}`}
      </button>
      {error && (
        <span class="error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
