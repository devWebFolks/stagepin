import { avatarColor, initial } from './initial';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BRAND } from '@stagepin/shared/brand';
import { captureAnchor, isRenderedElement, type Anchor } from '@stagepin/shared/anchor';
import { watchLive } from '@stagepin/shared/live';
import type { CommentDTO, CommentReplyDTO, WidgetVersionsResponse } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';
import { captureViewport } from './auto-capture';
import { Avatar, avatarSrc } from './avatar';
import { Composer } from './composer';
import { captureContext } from './context';
import { useFrameTick, useResolvedAnchors } from './hooks';
import { prepareScreenshot } from './image';
import { Panel, type CardActions, type PlacementStatus, type Scope, type Tab } from './panel';
import { finishHint, hintDone } from './onboarding';
import { loadGuestProfile, saveGuestProfile, type GuestProfile, type KnownMember, type Session } from './session';
import { Thread } from './thread';
import { NewRoundDialog, ProfileDialog, ShareDialog } from './dialogs';
import { Toolbar, type Account, type DialogName } from './toolbar';
import { BAR_HEIGHT, currentPageUrl, PIN_HASH, pinHash } from './util';
import { useViewers } from './viewers';

type Mode = 'browse' | 'comment';
/** Comment mode survives reloads and page changes within the tab. */
const MODE_KEY = `${BRAND.slug}:comment-mode`;
/** Below this width the sidebar is a sheet over the page, so a page change closes it. */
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

/** An opened sidebar stays open across page changes within the tab, until it is closed. */
const PANEL_KEY = `${BRAND.slug}:panel`;

function storedPanel(): boolean {
  try {
    return window.sessionStorage.getItem(PANEL_KEY) === '1';
  } catch {
    return false;
  }
}

const wideEnoughForSidebar = () => window.innerWidth >= SHEET_BREAKPOINT;
/** Keep in step with `.panel { width }` in styles.ts. */
const PANEL_WIDTH = 340;
const PIN_SIZE = 30;
type Draft = { anchor: Anchor; element: Element; x: number; y: number; key: number };
type Placement = { status: 'visible'; x: number; y: number } | { status: 'hidden' | 'detached' };

type Props = {
  api: WidgetApi;
  host: HTMLElement;
  session: Session;
  initialComments: CommentDTO[];
  onSessionChange: (session: Session) => void;
  /** Members only: every version, newest first. */
  versions: WidgetVersionsResponse | null;
  /** The earlier version on screen, or null for the current one. */
  viewing: number | null;
  onVersion: (number: number) => void;
  onNewRound: (name: string) => Promise<void>;
  /** Members only: looks for a round started elsewhere, such as in the dashboard. */
  onRefreshVersions: () => Promise<void>;
  onSignOut: () => void;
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

/**
 * Where the comment's pin tip goes in the viewport: the spot that was clicked, kept as a
 * share of the element's box so it follows the element when the layout changes.
 */
function place(comment: CommentDTO, element: Element | undefined): Placement {
  if (!element) return { status: 'detached' };
  if (!isRenderedElement(element)) return { status: 'hidden' };
  const r = element.getBoundingClientRect();
  const x = r.left + comment.anchor.offset.x * r.width;
  const y = r.top + comment.anchor.offset.y * r.height;
  // The bubble grows up and right from its tip: by the top and right edges of the document
  // it moves just enough to stay whole, as no scrolling would bring the rest into view.
  return {
    status: 'visible',
    x: Math.min(x, document.documentElement.clientWidth - PIN_SIZE - 4),
    y: Math.max(y, PIN_SIZE + 2 - window.scrollY),
  };
}

// ---- list updates shared by "this page" and "all pages" ----

/** The same list object when nothing changed, so the pins are not looked up again. */
function keepIfSame<T extends CommentDTO[] | null>(prev: T, next: CommentDTO[]): T | CommentDTO[] {
  return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
}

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

export function App({ api, host, session: initialSession, initialComments, onSessionChange, versions, viewing, onVersion, onNewRound, onRefreshVersions, onSignOut, firstRun }: Props) {
  // An earlier round is a record of a past round: it can be read, not changed.
  const readOnly = viewing !== null;
  const viewingName = versions?.versions.find((v) => v.number === viewing)?.name ?? `Round ${viewing}`;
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
  // Comment mode starts with the bar alone; the sidebar opens from its Comments button.
  const [panelOpen, setPanelState] = useState(() => storedMode() === 'comment' && wideEnoughForSidebar() && storedPanel());
  const setPanelOpen = (open: boolean) => {
    setPanelState(open);
    try {
      if (open) window.sessionStorage.setItem(PANEL_KEY, '1');
      else window.sessionStorage.removeItem(PANEL_KEY);
    } catch {
      // Storage can be blocked; the sidebar then closes with the page.
    }
  };
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const viewers = useViewers(api);
  // What is left in an earlier version was resolved in it, so that list opens first.
  const [tab, setTab] = useState<Tab>(readOnly ? 'resolved' : 'active');
  const [scope, setScope] = useState<Scope>('page');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Review token for shareable comment links: undefined until asked for, null when there is none.
  const shareToken = useRef<string | null | undefined>(undefined);

  useFrameTick();
  const resolved = useResolvedAnchors(comments);
  const isMember = session.kind === 'member';
  // A guest gives a name and an email once; the email makes them one client on any device.
  const needsProfile = session.kind === 'guest' && (!session.displayName || !session.email);
  // What the name and email fields start with: this project's profile, else the one this
  // browser used on another project of the site.
  const remembered = loadGuestProfile();
  const guestProfile: GuestProfile | null =
    session.kind !== 'guest'
      ? null
      : {
          name: session.displayName ?? remembered?.name ?? '',
          email: session.email ?? remembered?.email ?? '',
        };

  const openOnPage = comments.filter((c) => c.status === 'open');
  const showResolvedPins = panelOpen && tab === 'resolved' && scope === 'page';
  // Outside Comment mode the page is shown clean: no pins, no sidebar, only the switch.
  const commenting = mode === 'comment';
  const pinned = !commenting
    ? []
    : readOnly
      ? comments
      : comments.filter((c) => c.status === 'open' || showResolvedPins || c.id === selectedId);
  const placements = new Map(comments.map((c) => [c.id, place(c, resolved.get(c.id)?.element)] as const));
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
  const me = viewers.find((v) => v.isYou);
  const account: Account = {
    name: session.displayName ?? me?.name ?? null,
    email: session.email ?? null,
    avatarUrl: session.avatarUrl ?? me?.avatarUrl ?? null,
    isMember,
  };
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

  // Closing the sidebar hands focus to its button, so the keyboard can bring it back.
  const commentsButton = useRef<HTMLButtonElement>(null);
  const wasPanelOpen = useRef(panelOpen);
  useEffect(() => {
    if (wasPanelOpen.current && !panelOpen) commentsButton.current?.focus({ preventScroll: true });
    wasPanelOpen.current = panelOpen;
  }, [panelOpen]);

  // The bar lies over the bottom of the page: a page that scrolls gets that much more room,
  // so its last lines can still be seen and commented on.
  useEffect(() => {
    const root = document.documentElement;
    if (!commenting || root.scrollHeight <= window.innerHeight) return;
    const before = root.style.paddingBottom;
    root.style.paddingBottom = `${BAR_HEIGHT}px`;
    return () => {
      root.style.paddingBottom = before;
      if (!root.getAttribute('style')) root.removeAttribute('style');
    };
  }, [commenting]);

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
      if (dialog) return setDialog(null);
      // The sidebar, a thread and the lightbox close themselves on Esc.
      if (e.composedPath().includes(host)) return;
      e.preventDefault();
      switchMode('browse');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, draft, hint, dialog]);

  // C turns Comment mode on and off, as in Figma, unless someone is typing. Read through
  // a ref, so quick presses always act on the mode that is on screen.
  const toolbar = useRef<HTMLDivElement>(null);
  const onShortcut = useRef<(e: KeyboardEvent) => void>(() => undefined);
  onShortcut.current = (e) => {
    if (e.key.toLowerCase() !== 'c' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented || draft || dialog) return;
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

  // What others do here or in the dashboard shows up without a reload: in Comment mode on
  // a timer and on coming back to the tab, and once when Comment mode is turned on.
  const listsAll = panelOpen && scope === 'all';
  const refresh = useRef<() => Promise<void>>(async () => undefined);
  refresh.current = async () => {
    const path = location.pathname;
    const before = api.writes;
    const [{ comments: fresh }] = await Promise.all([
      listsAll ? api.listAll() : api.listComments(path),
      onRefreshVersions().catch(() => undefined),
    ]);
    // A change made here meanwhile may be newer than this answer; the page may be another one.
    if (api.writes !== before || location.pathname !== path) return;
    setComments((prev) => keepIfSame(prev, listsAll ? fresh.filter((c) => c.pagePath === path) : fresh));
    if (listsAll) setAll((prev) => keepIfSame(prev, fresh));
  };
  const justLoaded = useRef(true);
  useEffect(() => {
    const first = justLoaded.current;
    justLoaded.current = false;
    if (!commenting) return;
    if (!first) refresh.current().catch(() => undefined);
    return watchLive(() => refresh.current());
  }, [commenting]);

  const ensureProfile = async (profile?: GuestProfile) => {
    if (!profile) return;
    const me = await api.updateGuest(profile.name, profile.email);
    const next: Session = { ...session, displayName: me.displayName, ...(me.email ? { email: me.email } : {}) };
    setSession(next);
    onSessionChange(next);
    if (me.email) saveGuestProfile({ name: me.displayName, email: me.email });
    // The same client may have commented from another device: those comments are now
    // theirs too, and every comment of theirs carries the new name.
    try {
      const { comments: fresh } = await api.listComments(location.pathname);
      setComments(fresh);
      setAll((prev) => (prev ? prev.map((c) => (c.mine ? { ...c, authorName: me.displayName } : c)) : prev));
    } catch {
      // Keep the list as it was; the next page load brings the change.
    }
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
    }
  };

  /** The page on screen with the review token, for the Share dialog. */
  const loadShareLink = async () => {
    const token = shareToken.current ?? (await api.shareToken());
    if (!token) return null;
    shareToken.current = token;
    const url = new URL(currentPageUrl());
    url.searchParams.set('review', token);
    return url.toString();
  };

  // Taken when the composer opens, not on Post: by then a slider has moved on, or the
  // reviewer has scrolled. Kept for that composer only.
  const autoShot = useRef<{ key: number; shot: Promise<Blob> } | null>(null);
  const takeShot = (d: Draft): Promise<Blob> => {
    if (autoShot.current?.key !== d.key) {
      const shot = captureViewport(host, d.element).then(prepareScreenshot);
      autoShot.current = { key: d.key, shot };
      shot.catch(() => {
        if (autoShot.current?.shot === shot) autoShot.current = null; // Post tries once more
      });
    }
    return autoShot.current!.shot;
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
    setInReview: async (c, on) => {
      const res = await api.updateComment(c.id, { inReview: on });
      if ('comment' in res) update((list) => replaceRoot(list, res.comment));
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
    reply: async (c, body, profile) => {
      await ensureProfile(profile);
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
          needsProfile={needsProfile}
          profile={guestProfile}
          onCancel={() => setDraft(null)}
          onAutoScreenshot={() => void takeShot(draft)}
          onSubmit={async ({ body, profile, image, autoScreenshot }) => {
            await ensureProfile(profile);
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
                const shot = await takeShot(draft);
                const res = await api.updateComment(comment.id, { screenshotPath: (await api.upload(shot)).screenshotPath });
                if ('comment' in res) comment = res.comment;
              } catch (err) {
                console.warn('[stagepin] automatic screenshot failed', err);
              }
            }
            // A background refresh may have brought it in while the screenshot was on its way.
            update((list) => (list.some((c) => c.id === comment.id) ? replaceRoot(list, comment) : [...list, comment]));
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
          readOnly={readOnly}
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
          needsProfile={needsProfile}
          profile={guestProfile}
          myName={myName}
          myAvatar={myAvatar}
          actions={actions}
          onClose={() => setSelectedId(null)}
        />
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

      <Toolbar
        barRef={toolbar}
        commentsRef={commentsButton}
        commenting={commenting}
        openCount={openOnPage.length}
        panelOpen={panelOpen}
        versions={versions}
        viewing={viewing}
        viewers={viewers}
        account={account}
        onMode={() => switchMode(commenting ? 'browse' : 'comment')}
        onPanel={() => setPanelOpen(!panelOpen)}
        onVersion={onVersion}
        onDialog={setDialog}
        onSignOut={onSignOut}
      />

      {dialog === 'round' && versions && (
        <NewRoundDialog
          current={versions.versions.find((v) => v.number === versions.current)?.name ?? 'the current round'}
          onCreate={async (name) => {
            await onNewRound(name);
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'share' && <ShareDialog loadLink={loadShareLink} viewers={viewers} onClose={() => setDialog(null)} />}
      {dialog === 'profile' && (
        <ProfileDialog
          profile={guestProfile}
          onSave={async (profile) => {
            await ensureProfile(profile);
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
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
 * With a member who signed in here before in this browser it reads "Continue as <name>"
 * with their avatar.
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
