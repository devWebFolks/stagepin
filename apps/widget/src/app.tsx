import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { extensionOf } from '@stagepin/shared/attachments';
import { BRAND } from '@stagepin/shared/brand';
import { captureAnchor, isRenderedElement, showsSameContent, type Anchor } from '@stagepin/shared/anchor';
import { DEFAULT_FILTERS, listComments, type CommentFilters } from '@stagepin/shared/comment-list';
import { breakpointFor } from '@stagepin/shared/context';
import { watchLive } from '@stagepin/shared/live';
import { isWebUrl, siteLink } from '@stagepin/shared/links';
import { pagePathOf, pageQueryOf } from '@stagepin/shared/page';
import type { CommentDTO, CommentReplyDTO, ListCommentsResponse, MarkReadInput } from '@stagepin/shared/schemas';
import { WidgetApiError, type WidgetApi } from './api';
import { captureContext, captureViewport, loadPageTools, prepareScreenshot } from './auto-capture';
import { Avatar } from './avatar';
import type { PageTools } from './capture-page';
import { Composer } from './composer';
import { useDock } from './dock';
import { saveDraft } from './draft';
import { closeOnEscape } from './escape';
import type { Picked } from './files';
import { inFrame, saveResponsive, takeResponsive, tell, useMessages, type FramedPage, type FrameMessage, type Responsive } from './frame';
import { useFrameTick, useMovingSpots, useResolvedAnchors } from './hooks';
import { Panel, type CardActions, type PlacementStatus } from './panel';
import { useLinger } from './motion';
import { finishHint, hintDone } from './onboarding';
import { Pin } from './pin';
import { isRecording, loadRecorder, posted } from './record';
import { loadGuestProfile, loadSession, saveGuestProfile, type GuestProfile, type KnownMember, type Session } from './session';
import { Stage } from './stage';
import { readStored, writeStored } from './storage';
import { Thread } from './thread';
import { DeleteDialog, ProfileDialog, ShareDialog, showShare } from './dialogs';
import type { ShareProps } from './share-page';
import { Toolbar, type Account, type DialogName } from './toolbar';
import { BAR_HEIGHT, currentPageUrl, PIN_HASH, pinHash } from './util';
import { useViewers } from './viewers';
import type { Written } from './write-field';

export type Mode = 'browse' | 'comment';
/** Comment mode survives reloads and page changes within the tab. */
const MODE_KEY = `${BRAND.slug}:comment-mode`;
/** Below this width the sidebar is a sheet over the page, so a page change closes it. */
const SHEET_BREAKPOINT = 480;

const storedMode = (): Mode => (readStored('sessionStorage', MODE_KEY) ? 'comment' : 'browse');

export const storeMode = (mode: Mode) => writeStored('sessionStorage', MODE_KEY, mode === 'comment' ? '1' : null);

/** An opened sidebar stays open across page changes within the tab, until it is closed. */
const PANEL_KEY = `${BRAND.slug}:panel`;

/** Hiding the pins of resolved comments is a habit of the person: kept in this browser. */
const HIDE_RESOLVED_KEY = `${BRAND.slug}:hide-resolved-pins`;

const wideEnoughForSidebar = () => window.innerWidth >= SHEET_BREAKPOINT;
/** Keep in step with `.panel { width }` in styles.ts. */
const PANEL_WIDTH = 240;
/** From this width on the page moves over for the sidebar; below it the sidebar lies over the page. */
const DOCK_BREAKPOINT = 1024;
const PIN_SIZE = 30;
/** `x` and `y` are where the click was on the page, so they hold while it scrolls. */
type Draft = { anchor: Anchor; element: Element; x: number; y: number; scroll: { x: number; y: number }; key: number };
type Placement = { status: 'visible'; x: number; y: number } | { status: 'hidden' | 'detached' | 'elsewhere' };

type Props = {
  api: WidgetApi;
  host: HTMLElement;
  session: Session;
  initialComments: CommentDTO[];
  /** Unread threads on the site's other pages. */
  initialElsewhere: number;
  onSessionChange: (session: Session) => void;
  onSignOut: () => void;
  /** Opens the sign-in window for someone here as a guest who is on the team. */
  onSignIn: () => Promise<void>;
  /** The project takes a screenshot with every comment; its owner can turn that off in the dashboard. */
  autoScreenshot: boolean;
  canRecord: boolean;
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

/** The spot that was clicked, in the viewport. */
function spotOf(anchor: Anchor, element: Element) {
  const r = element.getBoundingClientRect();
  return { x: r.left + anchor.offset.x * r.width, y: r.top + anchor.offset.y * r.height };
}

/**
 * Where a comment's pin tip goes in the viewport: the spot that was clicked, kept as a
 * share of the element's box so it follows the element when the layout changes.
 */
function place(anchor: Anchor, element: Element | undefined): Placement {
  if (!element) return { status: 'detached' };
  if (!isRenderedElement(element)) return { status: 'hidden' };
  const { x, y } = spotOf(anchor, element);
  // The bubble grows up and right from its tip: by the top and right edges of the document
  // it moves just enough to stay whole, as no scrolling would bring the rest into view.
  // A spot past those edges, as in a slider or a page scrolled by a script, takes its pin along.
  const width = document.documentElement.clientWidth;
  return {
    status: 'visible',
    x: x > width ? x : Math.min(x, width - PIN_SIZE - 4),
    y: y < 0 ? y : Math.max(y, PIN_SIZE + 2 - window.scrollY),
  };
}

/** Left on this path with another query (?product=1), and what is here now is not what it is about. */
function isAnotherPage(c: CommentDTO, element: Element | undefined): boolean {
  if (!URL.canParse(c.pageUrl)) return false;
  const query = pageQueryOf(new URL(c.pageUrl).search);
  if (query === pageQueryOf(location.search)) return false;
  // Missing here: on the plain page too, as far as anyone knows, unless its own page had a query.
  return element ? !showsSameContent(element, c.anchor) : query !== '';
}

/** When the last message of the thread was written. */
const newestIn = (c: CommentDTO): string => [c, ...c.replies].reduce((last, m) => (m.createdAt > last ? m.createdAt : last), c.createdAt);

const asRead = (c: CommentDTO): CommentDTO => (c.unread ? { ...c, unread: false, newReplies: 0 } : c);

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

export function App({ api, host, session: initialSession, initialComments, initialElsewhere, onSessionChange, onSignOut, onSignIn, autoScreenshot, canRecord }: Props) {
  const [session, setSession] = useState(initialSession);
  const [comments, setComments] = useState(initialComments);
  const [all, setAll] = useState<CommentDTO[] | null>(null);
  const [elsewhere, setElsewhere] = useState(initialElsewhere);
  const [mode, setMode] = useState<Mode>(storedMode);
  const [hint, setHint] = useState(() => initialSession.kind === 'guest' && !hintDone());
  const hintRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hoverEl, setHoverEl] = useState<Element | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ el: Element; key: number } | null>(null);
  // Comment mode starts with the bar alone; the sidebar opens from its Comments button.
  const [panelOpen, setPanelState] = useState(() => !inFrame && storedMode() === 'comment' && wideEnoughForSidebar() && readStored('sessionStorage', PANEL_KEY) !== null);
  const setPanelOpen = (open: boolean) => {
    setPanelState(open);
    writeStored('sessionStorage', PANEL_KEY, open ? '1' : null);
  };
  const [dialog, setDialog] = useState<DialogName | null>(null);
  /** A guest gave this email and it is on the team: the dialog asks them to sign in. */
  const [teamEmail, setTeamEmail] = useState<string | null>(null);
  /** They gave an email someone already comments under: the dialog asks for the code sent to it. */
  const [codeFor, setCodeFor] = useState<GuestProfile | null>(null);
  const [removing, setRemoving] = useState<CommentDTO | CommentReplyDTO | null>(null);
  const viewers = useViewers(api, !inFrame);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<CommentFilters>(() => ({ ...DEFAULT_FILTERS, resolvedPins: !readStored('localStorage', HIDE_RESOLVED_KEY) }));
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Responsive view, see frame.ts. Outside: the open view and what the widget in it reports.
  const [responsive, setResponsive] = useState<Responsive | null>(takeResponsive);
  const [framed, setFramed] = useState<FramedPage | null>(null);
  const [statuses, setStatuses] = useState<Record<string, PlacementStatus>>({});
  const lastWidth = useRef(responsive?.width ?? 375);
  const frame = useRef<HTMLIFrameElement>(null);
  const other = () => (inFrame ? window.parent : frame.current?.contentWindow);
  // Inside: the sidebar is outside, and says whether resolved comments keep their pins.
  const [resolvedPins, setResolvedPins] = useState(filters.resolvedPins);
  /** The page being commented on: the one in the frame when there is one. */
  const path = framed?.path ?? pagePathOf(location.pathname);
  const pathRef = useRef(path);
  const justRead = useRef<string | null>(null);
  pathRef.current = path;

  // Asking for the review token that goes into links, see prepareLink.
  const asking = useRef(false);
  const [noLink, setNoLink] = useState(false);

  // Without them (blocked, offline) the pins still stand on their spots, but are never covered.
  const [tools, setTools] = useState<PageTools | null>(null);
  useEffect(() => {
    if (mode === 'comment') loadPageTools().then(setTools, () => undefined);
  }, [mode]);

  useFrameTick();
  const resolved = useResolvedAnchors(comments);
  const others = useMemo(
    () => new Set(comments.filter((c) => isAnotherPage(c, resolved.get(c.id)?.element)).map((c) => c.id)),
    [comments, resolved, location.search],
  );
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

  const showResolvedPins = inFrame ? resolvedPins : filters.resolvedPins;
  // Outside Comment mode the page is shown clean: no pins, no sidebar, only the switch.
  const commenting = mode === 'comment';
  // With the view open, the comments are in the frame.
  const onPage = commenting && !responsive;
  // Resolved ones first, so that they lie under what is still open.
  const pinned = onPage
    ? comments
        .filter((c) => c.status === 'open' || showResolvedPins || c.id === selectedId)
        .sort((a, b) => Number(b.status === 'resolved') - Number(a.status === 'resolved'))
    : [];
  const placements = new Map<string, Placement>(comments.map((c) => [c.id, others.has(c.id) ? { status: 'elsewhere' } : place(c.anchor, resolved.get(c.id)?.element)]));
  // The spot being commented, marked from the click until the comment has its own pin there.
  const draftPin = draft ? place(draft.anchor, draft.element) : null;
  /** The page has slid over the spot, as over a sticky hero: its pin goes with it. */
  const covered = (anchor: Anchor, element?: Element) => !!element && !!tools?.isCovered(host, element, spotOf(anchor, element));
  useMovingSpots(onPage && (pinned.length > 0 || draft !== null), (cover) =>
    [...pinned.map((c) => ({ anchor: c.anchor, element: resolved.get(c.id)?.element })), ...(draft ? [draft] : [])]
      .map(({ anchor, element }) => {
        const p = place(anchor, element);
        return p.status === 'visible' ? `${p.x.toFixed(1)} ${p.y.toFixed(1)} ${cover && covered(anchor, element)}` : p.status;
      })
      .join(),
  );
  // The thread popover belongs to a comment of this page; the composer takes its place.
  const openComment = draft || responsive ? undefined : comments.find((c) => c.id === selectedId);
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
  const panelShown = useLinger(panelOpen);
  // The bar and the sidebar stand beside the page, not over it.
  const dock = inFrame || responsive ? { left: 0, bottom: 0 } : { left: window.innerWidth >= DOCK_BREAKPOINT ? panelWidth : 0, bottom: commenting ? BAR_HEIGHT : 0 };
  useDock(host, dock.left, dock.bottom);

  const listable = filters.page ? comments : (all ?? []);
  // Opening a thread reads it. With the unread first, its card stays where it was clicked until the thread is closed.
  if (selectedId !== justRead.current) justRead.current = listable.some((c) => c.id === selectedId && c.unread) ? selectedId : null;
  const listed = listComments(listable, filters, query, justRead.current);
  const countOf = (status: CommentFilters['status']) => listComments(listable, { ...filters, status }, query).length;
  const hasUnread = elsewhere > 0 || comments.some((c) => c.unread);
  // Only for a card that is still in the list: it may have been resolved away under the pointer.
  const pointedAt = inFrame || (panelOpen && listed.some((c) => c.id === highlighted)) ? highlighted : null;
  const pointedEl = pointedAt && !responsive ? resolved.get(pointedAt)?.element : undefined;
  const highlightedEl = pointedEl && !covered(comments.find((c) => c.id === pointedAt)!.anchor, pointedEl) ? pointedEl : undefined;

  const update = (fn: (list: CommentDTO[]) => CommentDTO[]) => {
    setComments(fn);
    setAll((prev) => (prev ? fn(prev) : prev));
    tell(other(), { type: 'changed' });
  };

  /** Shown as read at once; the other window hears of it when the API has it, or it would ask too early. */
  const markRead = (input: MarkReadInput) => {
    const mark = (list: CommentDTO[]) => list.map((c) => ('all' in input || c.id === input.id ? asRead(c) : c));
    setComments(mark);
    setAll((prev) => (prev ? mark(prev) : prev));
    if ('all' in input) setElsewhere(0);
    // After a failure the next refresh brings the marks back.
    api.markRead(input).then(() => tell(other(), { type: 'changed' }), () => undefined);
  };
  // An open thread is read, and so is what arrives while it is open. An API that knows nothing of it says nothing of it.
  const reading = openComment?.unread ? openComment : null;
  useEffect(() => {
    if (reading) markRead({ id: reading.id, until: newestIn(reading) });
  }, [reading && reading.id + newestIn(reading)]);

  const focusElement = (c: CommentDTO) => {
    // An element that is not rendered right now (an inactive slide or tab, hidden at
    // this breakpoint) still has a place on the page: go to its nearest visible ancestor.
    let el: Element | null = resolved.get(c.id)?.element ?? null;
    while (el && !isRenderedElement(el)) el = el.parentElement;
    if (!el || el === document.body || el === document.documentElement) return;
    const at = el;
    const flashIt = () => setFlash({ el: at, key: Date.now() });
    const spot = () => spotOf(c.anchor, at);
    const breakpoint = breakpointFor(window.innerWidth - dock.left);
    loadPageTools()
      .then(async (page) => {
        const seen = () => !page.isCovered(host, at, spot());
        // Under another section now: marked once the page has got there.
        const now = seen();
        if (now) flashIt();
        await page.reveal(at, spot, seen, c.context?.breakpoint === breakpoint ? c.context.scroll.y : undefined);
        if (!now) flashIt();
      })
      .catch(() => {
        at.scrollIntoView({ block: 'center', behavior: 'smooth' });
        flashIt();
      });
  };

  const openThread = (c: CommentDTO) => {
    setMode('comment');
    storeMode('comment');
    setSelectedId(c.id);
  };

  // Images are shown in the list and in the thread: each is fetched once.
  const shots = useRef(new Map<string, Promise<Blob>>());
  const loadImage = (id: string, path: string) => {
    const key = `${id}/${path}`;
    const known = shots.current.get(key);
    if (known) return known;
    const loading = api.image(id, path);
    shots.current.set(key, loading);
    loading.catch(() => shots.current.delete(key));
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

  // Arriving from another page through page_url#stagepin-<number>.
  useEffect(() => {
    const number = Number(PIN_HASH.exec(location.hash)?.[1]);
    const target = number ? initialComments.find((c) => c.number === number) : undefined;
    if (!target) return;
    openThread(target);
    requestAnimationFrame(() => focusElement(target));
  }, []);

  // Esc leaves the composer first, then Comment mode. The listener only exists in Comment mode,
  // and is in place before the next key press, or an Esc right after the composer opens is lost.
  useLayoutEffect(() => {
    if (mode !== 'comment') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isRecording(host)) return;
      if (closeOnEscape()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (draft) {
        e.preventDefault();
        setDraft(null);
        return;
      }
      if (dialog) return setDialog(null);
      if (removing) return setRemoving(null);
      // The sidebar, a thread and the lightbox close themselves on Esc.
      if (e.composedPath().includes(host)) return;
      e.preventDefault();
      // A thread that has lost the focus, as after a press on one of its buttons, still goes first.
      if (openComment) return setSelectedId(null);
      switchMode('browse');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, draft, hint, dialog, removing, openComment?.id]);

  // C turns Comment mode on and off, as in Figma, unless someone is typing. Read through
  // a ref, so quick presses always act on the mode that is on screen.
  const toolbar = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const onShortcut = useRef<(e: KeyboardEvent) => void>(() => undefined);
  onShortcut.current = (e) => {
    if (e.key.toLowerCase() !== 'c' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented || draft || dialog || removing || isRecording(host)) return;
    const from = e.composedPath()[0];
    if (from instanceof HTMLElement && (from.isContentEditable || from.closest('input, textarea, select'))) return;
    // The widget's shadow root is closed, so its own fields never show up in the event's path.
    const shadow = layer.current?.getRootNode();
    if (shadow instanceof ShadowRoot && shadow.activeElement?.matches('input, textarea, select')) return;
    toggleMode();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sendState = () => tell(other(), { type: 'state', commenting, resolvedPins: showResolvedPins, highlighted: pointedAt });
  useMessages(other, (m: FrameMessage) => {
    if (m.type === 'changed') refresh.current().catch(() => undefined);
    else if (m.type === 'session') {
      const next = loadSession(api.projectKey);
      if (!next) return;
      setSession(next);
      onSessionChange(next);
    } else if (inFrame) {
      if (m.type === 'state') {
        if (m.commenting !== commenting) switchMode(m.commenting ? 'comment' : 'browse');
        setResolvedPins(m.resolvedPins);
        setHighlighted(m.highlighted);
      } else if (m.type === 'select') {
        const target = comments.find((c) => c.id === m.id);
        setSelectedId(target?.id ?? null);
        if (!target) return;
        setDraft(null);
        focusElement(target);
      }
    } else if (responsive) {
      if (m.type === 'page') {
        setFramed(m.page);
        setStatuses({});
        saveResponsive({ width: responsive.width, src: m.page.url });
        sendState();
      } else if (m.type === 'mode') {
        if (m.commenting !== commenting) switchMode(m.commenting ? 'comment' : 'browse');
      } else if (m.type === 'selected') setSelectedId(m.id);
      else if (m.type === 'statuses') setStatuses(m.statuses);
    }
  });
  useEffect(() => {
    if (inFrame) tell(other(), { type: 'page', page: { path: pagePathOf(location.pathname), url: currentPageUrl() } });
  }, []);
  useEffect(() => {
    if (inFrame) tell(other(), { type: 'mode', commenting });
  }, [commenting]);
  useEffect(() => {
    if (inFrame) tell(other(), { type: 'selected', id: selectedId });
  }, [selectedId]);
  useEffect(() => {
    if (!inFrame) sendState();
  }, [commenting, showResolvedPins, pointedAt]);
  const told = useRef('');
  useEffect(() => {
    if (!inFrame) return;
    const now = Object.fromEntries([...placements].map(([id, p]) => [id, p.status]));
    const text = JSON.stringify(now);
    if (text === told.current) return;
    told.current = text;
    tell(other(), { type: 'statuses', statuses: now });
  });

  // Another page in the frame has other comments, and so has this one after closing the view.
  const listedPath = useRef(path);
  useEffect(() => {
    if (listedPath.current === path) return;
    listedPath.current = path;
    setComments([]);
    refresh.current().catch(() => undefined);
  }, [path]);

  const setWidth = (width: number) => {
    if (!responsive) return;
    lastWidth.current = width;
    setResponsive({ ...responsive, width });
    if (framed) saveResponsive({ width, src: framed.url });
  };

  const toggleResponsive = () => {
    const selected = comments.find((c) => c.id === selectedId);
    const hash = selected ? pinHash(selected.number) : '';
    if (!responsive) {
      setDraft(null);
      setHoverEl(null);
      setResponsive({ width: lastWidth.current, src: currentPageUrl() + hash });
      return;
    }
    saveResponsive(null);
    // The page in the frame may be another one by now: go on from there.
    if (framed && framed.url !== currentPageUrl()) return location.assign(framed.url + hash);
    setResponsive(null);
    setFramed(null);
  };

  // The list of the whole site is fetched each time it is opened.
  useEffect(() => {
    if (!panelOpen || filters.page) return;
    let alive = true;
    setAll(null);
    api
      .listAll()
      .then((res) => alive && setAll(res.comments))
      .catch(() => alive && setAll([]));
    return () => {
      alive = false;
    };
  }, [panelOpen, filters.page]);

  // What others do here or in the dashboard shows up without a reload: in Comment mode on
  // a timer and on coming back to the tab, and once when Comment mode is turned on.
  const listsAll = panelOpen && !filters.page;
  const refresh = useRef<() => Promise<void>>(async () => undefined);
  refresh.current = async () => {
    const path = pathRef.current;
    const before = api.writes;
    const answer: ListCommentsResponse = await (listsAll ? api.listAll() : api.listComments(path));
    const fresh = answer.comments;
    // A change made here meanwhile may be newer than this answer; the page may be another one.
    if (api.writes !== before || pathRef.current !== path) return;
    setComments((prev) => keepIfSame(prev, listsAll ? fresh.filter((c) => c.pagePath === path) : fresh));
    if (listsAll) setAll((prev) => keepIfSame(prev, fresh));
    setElsewhere(listsAll ? fresh.filter((c) => c.unread && c.pagePath !== path).length : (answer.unreadElsewhere ?? 0));
  };
  const justLoaded = useRef(true);
  useEffect(() => {
    const first = justLoaded.current;
    justLoaded.current = false;
    if (!commenting) return;
    if (!first) refresh.current().catch(() => undefined);
    return watchLive(() => refresh.current());
  }, [commenting]);

  const ensureProfile = async (profile?: GuestProfile, code?: string) => {
    if (!profile) return;
    const me = await api.updateGuest(profile.name, profile.email, code).catch((err) => {
      if (err instanceof WidgetApiError && err.code === 'team_email') {
        setTeamEmail(profile.email);
        setDialog((open) => open ?? 'join');
      } else if (err instanceof WidgetApiError && err.code === 'email_code') {
        setCodeFor(profile);
        setDialog((open) => open ?? 'join');
      }
      throw err;
    });
    setCodeFor(null);
    const next: Session = { ...session, displayName: me.displayName, ...(me.email ? { email: me.email } : {}) };
    setSession(next);
    onSessionChange(next);
    if (me.email) saveGuestProfile({ name: me.displayName, email: me.email });
    tell(other(), { type: 'session' });
    // The same client may have commented from another device: those comments are now
    // theirs too, and every comment of theirs carries the new name.
    try {
      const { comments: fresh } = await api.listComments(pathRef.current);
      setComments(fresh);
      tell(other(), { type: 'changed' });
      setAll((prev) => (prev ? prev.map((c) => (c.mine ? { ...c, authorName: me.displayName } : c)) : prev));
    } catch {
      // Keep the list as it was; the next page load brings the change.
    }
  };

  // A recording is for a page as wide as the window, in a browser that can record a tab.
  const recordable = canRecord && !responsive && !!navigator.mediaDevices?.getDisplayMedia;
  useEffect(() => {
    // Ahead of the click, which the browser's question has to follow at once.
    if (commenting && recordable) loadRecorder().catch(() => undefined);
  }, [commenting, recordable]);
  const record = () => {
    if (needsProfile) return setDialog('join');
    setDraft(null);
    setSelectedId(null);
    setPanelOpen(false);
    endHint();
    loadRecorder().then(
      (r) => r.start({ api, host, app: layer.current!.parentElement!, context: () => captureContext(0), onPosted: (c) => posted.show(c) }),
      () => undefined, // blocked or offline: the next click tries again
    );
  };
  posted.show = (comment) => {
    update((list) => (list.some((c) => c.id === comment.id) ? replaceRoot(list, comment) : [...list, comment]));
    openThread(comment);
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

  /** The switch and the C key. A client says who they are before their first time in Comment mode. */
  const toggleMode = () => {
    if (!commenting && needsProfile) setDialog('join');
    else switchMode(commenting ? 'browse' : 'comment');
  };

  /** Asks for the token that goes into links, once for as long as the person is signed in. */
  const prepareLink = () => {
    if (session.shareToken || asking.current) return;
    asking.current = true;
    api
      .shareToken()
      .catch(() => null) // a comment link still points at the comment for people who have access
      .then((token) => {
        asking.current = false;
        setNoLink(!token);
        if (!token) return;
        const stored = loadSession(api.projectKey);
        const current = stored?.token === session.token;
        const next: Session = { ...(current ? stored : session), shareToken: token };
        setSession(next);
        // Signed out meanwhile: nothing to keep it with.
        if (current) onSessionChange(next);
      });
  };

  /** The page on screen with the review token, for the Share dialog. */
  const shareLink = () => {
    if (!session.shareToken) return null;
    return siteLink(__DASHBOARD_URL__, session.shareToken, framed?.url ?? currentPageUrl());
  };
  const share: ShareProps = { ask: isMember ? api.ask : null, who: session.token, link: shareLink(), failed: noLink, viewers };

  // The bar holds the Share button: what the dialog shows is fetched with the bar, not on the click.
  useEffect(() => {
    if (!commenting || inFrame) return;
    prepareLink();
    showShare(null, share).catch(() => undefined); // the dialog tries again, and says so if it fails
  }, [commenting]);
  useEffect(() => {
    if (dialog === 'share') prepareLink();
  }, [dialog]);

  // Taken when the composer opens, not on Post: by then a slider has moved on, or the
  // reviewer has scrolled. Kept for that composer only.
  const autoShot = useRef<{ key: number; shot: Promise<Blob> } | null>(null);
  const takeShot = (d: Draft): Promise<Blob> => {
    if (autoShot.current?.key !== d.key) {
      const shot = captureViewport(host, d.element, dock).then(prepareScreenshot);
      autoShot.current = { key: d.key, shot };
      shot.catch(() => {
        if (autoShot.current?.shot === shot) autoShot.current = null; // Post tries once more
      });
    }
    return autoShot.current!.shot;
  };

  // Follows the comment in the background: nobody waits for it, and a failure must not lose the comment.
  // Screenshots carry no pins, only the outline of the commented element.
  const attachShot = async (id: string, shot: Promise<Blob>) => {
    try {
      const { screenshotPath } = await api.upload(await shot);
      const res = await api.updateComment(id, { screenshotPath });
      if ('comment' in res) update((list) => replaceRoot(list, res.comment));
    } catch (err) {
      console.warn('[stagepin] automatic screenshot failed', err);
    }
  };

  // Posting again after an error does not send the files twice.
  const uploaded = useRef(new WeakMap<Blob, string>());
  const uploadOnce = async ({ blob, name }: Picked): Promise<string> => {
    const known = uploaded.current.get(blob);
    if (known) return known;
    const { screenshotPath } = await api.upload(blob, name && extensionOf(name));
    uploaded.current.set(blob, screenshotPath);
    return screenshotPath;
  };

  /** What was written, as the API takes it: the images and files uploaded, nothing empty sent along. */
  const ready = async ({ body, files: picked, mentions }: Written) => {
    const sent = await Promise.all(picked.map(async (file) => ({ path: await uploadOnce(file), name: file.name })));
    const imagePaths = sent.flatMap(({ path, name }) => (name === undefined ? [path] : []));
    const files = sent.flatMap(({ path, name }) => (name === undefined ? [] : [{ path, name }]));
    return { body, ...(imagePaths.length > 0 ? { imagePaths } : {}), ...(files.length > 0 ? { files } : {}), ...(mentions.length > 0 ? { mentions } : {}) };
  };

  const loadPeople = async () => (await api.people()).people;

  const actions: CardActions = {
    select: (c) => {
      setSelectedId(c.id);
      if (responsive) {
        if (statusOf(c) !== 'elsewhere') return tell(other(), { type: 'select', id: c.id });
        // On this host whatever host the comment was left on, or the view could not reach into the page.
        const to = new URL(c.pageUrl);
        frame.current?.contentWindow?.location.assign(location.origin + to.pathname + to.search + pinHash(c.number));
      } else if (statusOf(c) !== 'elsewhere') focusElement(c);
      // A stored address is never run: only a web page is opened.
      else if (isWebUrl(c.pageUrl)) location.assign(c.pageUrl + pinHash(c.number));
    },
    highlight: (c) => setHighlighted(c?.id ?? null),
    setStatus: async (c, status) => {
      const res = await api.updateComment(c.id, { status });
      if ('comment' in res) update((list) => replaceRoot(list, res.comment));
      // Like Figma: nothing is left to do in the thread, so it closes.
      if (status !== 'resolved' || c.id !== selectedId) return;
      setSelectedId(null);
      if (responsive) tell(other(), { type: 'select', id: null });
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
    remove: setRemoving,
    reply: async (c, written, profile) => {
      await ensureProfile(profile);
      const { reply, reopened } = await api.reply({ parentId: c.id, pageUrl: c.pageUrl, context: await captureContext(dock.left), ...(await ready(written)) });
      update((list) => {
        const next = upsertReply(list, reply);
        return reopened ? next.map((x) => (x.id === c.id ? { ...x, status: 'open', resolvedAt: null, resolvedBy: null } : x)) : next;
      });
    },
    loadImage,
    loadFile: (id, path) => api.image(id, path),
    prepareLink,
    linkTo: (c) => {
      const url = c.pageUrl + pinHash(c.number);
      return session.shareToken ? siteLink(__DASHBOARD_URL__, session.shareToken, url) : url;
    },
  };

  const statusOf = (c: CommentDTO): PlacementStatus =>
    c.pagePath !== path ? 'elsewhere' : responsive ? (statuses[c.id] ?? 'visible') : (placements.get(c.id)?.status ?? 'detached');

  return (
    <>
      {responsive && (
        <Stage
          frameRef={frame}
          host={host}
          src={responsive.src}
          width={responsive.width}
          framed={framed}
          left={panelWidth}
          bar={commenting}
          onWidth={setWidth}
          onClose={toggleResponsive}
        />
      )}
      {onPage && (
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
              x: e.clientX + window.scrollX,
              y: e.clientY + window.scrollY,
              scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
              key: Date.now(),
            });
          }}
        />
      )}
      {hoverEl && !draft && <div class="outline" style={rectStyle(hoverEl)} />}
      {draft && <div class="outline" style={rectStyle(draft.element)} />}
      {highlightedEl && isRenderedElement(highlightedEl) && !draft && <div class="outline" style={rectStyle(highlightedEl)} />}
      {flash && <div key={flash.key} class="outline flash" style={rectStyle(flash.el)} />}

      <div ref={layer} class="pins">
        {pinned.map((c) => {
          const p = placements.get(c.id);
          if (!p || p.status !== 'visible') return null;
          return (
            <Pin
              key={c.id}
              comment={c}
              x={p.x}
              y={p.y}
              covered={covered(c.anchor, resolved.get(c.id)?.element)}
              selected={c.id === selectedId}
              onToggle={() => setSelectedId(c.id === selectedId ? null : c.id)}
            />
          );
        })}
        {draft && draftPin?.status === 'visible' && (
          <span key={draft.key} class={`pin draft${covered(draft.anchor, draft.element) ? ' covered' : ''}`} aria-hidden="true" style={{ translate: `${draftPin.x}px ${draftPin.y}px` }} />
        )}
      </div>

      {hint && onPage && !draft && !openComment && (
        <div ref={hintRef} class="hint" role="status">
          Click anything to leave a comment
        </div>
      )}

      {draft && (
        <Composer
          // Beside the element where it is now; where the click was, if the page has removed it.
          draft={{
            key: draft.key,
            ...(draftPin?.status === 'visible' ? spotOf(draft.anchor, draft.element) : { x: draft.x - window.scrollX, y: draft.y - window.scrollY }),
          }}
          host={host}
          leftEdge={panelWidth}
          needsProfile={needsProfile}
          profile={guestProfile}
          loadPeople={loadPeople}
          draftFor={path}
          onCancel={() => {
            saveDraft(path, '');
            setDraft(null);
          }}
          onOpen={() => {
            if (autoScreenshot) void takeShot(draft);
          }}
          onSubmit={async ({ profile, ...written }) => {
            await ensureProfile(profile);
            const shot = autoScreenshot ? takeShot(draft) : null;
            const context = await captureContext(dock.left);
            const { comment } = await api.createComment({
              pageUrl: currentPageUrl(),
              anchor: draft.anchor,
              // The page may have been scrolled while the comment was being written.
              context: context && { ...context, scroll: draft.scroll },
              ...(await ready(written)),
            });
            if (shot) void attachShot(comment.id, shot);
            // A background refresh may have brought it in already.
            update((list) => (list.some((c) => c.id === comment.id) ? replaceRoot(list, comment) : [...list, comment]));
            endHint();
            setDraft(null);
          }}
        />
      )}

      {panelShown && !inFrame && (
        <Panel
          leaving={!panelOpen}
          comments={listed}
          counts={{ all: countOf('all'), open: countOf('open'), resolved: countOf('resolved') }}
          unreadElsewhere={elsewhere}
          query={query}
          filters={filters}
          selectedId={selectedId}
          statusOf={statusOf}
          actions={actions}
          loading={!filters.page && all === null}
          onQuery={setQuery}
          onFilters={(next) => {
            setFilters(next);
            writeStored('localStorage', HIDE_RESOLVED_KEY, next.resolvedPins ? null : '1');
          }}
          onReadAll={hasUnread ? () => markRead({ all: true }) : null}
          onClose={() => setPanelOpen(false)}
        />
      )}

      {openComment && (
        <Thread
          key={openComment.id}
          comment={openComment}
          pin={openPlacement?.status === 'visible' ? { x: openPlacement.x, y: openPlacement.y } : null}
          status={openPlacement?.status ?? 'detached'}
          leftEdge={panelWidth}
          isMember={isMember}
          needsProfile={needsProfile}
          profile={guestProfile}
          myName={myName}
          myAvatar={myAvatar}
          actions={actions}
          loadPeople={loadPeople}
          onClose={() => setSelectedId(null)}
        />
      )}

      {!inFrame && (
        <Toolbar
          barRef={toolbar}
          commentsRef={commentsButton}
          commenting={commenting}
          panelOpen={panelOpen}
          unread={hasUnread}
          responsive={responsive !== null}
          viewers={viewers}
          account={account}
          onMode={toggleMode}
          onPanel={() => setPanelOpen(!panelOpen)}
          onResponsive={toggleResponsive}
          onRecord={recordable ? record : null}
          onDialog={setDialog}
          onSignOut={onSignOut}
        />
      )}

      {removing && (
        <DeleteDialog
          target={removing}
          onDelete={async () => {
            await api.deleteComment(removing.id);
            update((list) => removeAny(list, removing.id));
            if (removing.id === selectedId) setSelectedId(null);
            setRemoving(null);
          }}
          onClose={() => setRemoving(null)}
        />
      )}
      {dialog === 'share' && <ShareDialog {...share} onClose={() => setDialog(null)} />}
      {(dialog === 'profile' || dialog === 'join') && (
        <ProfileDialog
          joining={dialog === 'join'}
          profile={guestProfile}
          teamEmail={teamEmail}
          codeFor={codeFor}
          onSignIn={onSignIn}
          onOtherEmail={() => {
            setTeamEmail(null);
            setCodeFor(null);
          }}
          onSave={async (profile, code) => {
            await ensureProfile(profile, code);
            setDialog(null);
            if (dialog === 'join') switchMode('comment');
          }}
          onClose={() => {
            setDialog(null);
            setTeamEmail(null);
            setCodeFor(null);
          }}
        />
      )}
    </>
  );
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
          onSignIn().catch((err) => setError(err.message));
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
