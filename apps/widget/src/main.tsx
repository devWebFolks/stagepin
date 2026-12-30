import { render } from 'preact';
import { BRAND } from '@stagepin/shared/brand';
import { SITE_PICTURE_MIN_WIDTH } from '@stagepin/shared/context';
import { pagePathOf } from '@stagepin/shared/page';
import type { ListCommentsResponse } from '@stagepin/shared/schemas';
import { WidgetApi, WidgetApiError } from './api';
import { captureContext, captureViewport, prepareScreenshot } from './auto-capture';
import { App, SignInPrompt, storeMode, type Mode } from './app';
import { clearSession, isQuiet, loadKnownMember, loadSession, saveKnownMember, saveSession, setQuiet, tokenKind, type KnownMember, type Session } from './session';
import { RECORDING_FRAME } from './frame';
import { openMemberSignIn, type MemberSignIn } from './signin';
import { STYLES } from './styles';
import { forgetViewers } from './viewers';

const VERSION = '0.3.0-m3';
const SESSION_ENDED: ReadonlySet<string> = new Set(['unauthorized', 'forbidden', 'link_revoked']);

// document.currentScript is only available while the script first runs.
function findScript(): HTMLScriptElement | null {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement && current.dataset.project) return current;
  return document.querySelector<HTMLScriptElement>('script[data-project]');
}

/** Removes a query parameter without a navigation. */
function stripParam(name: string): string | null {
  const url = new URL(location.href);
  const value = url.searchParams.get(name);
  if (value === null) return null;
  url.searchParams.delete(name);
  history.replaceState(history.state, '', url.toString());
  return value;
}

/**
 * Calls back when the path changes without a page load: patched pushState and
 * replaceState, plus popstate (spec section 6.1, step 5).
 */
function watchNavigation(onChange: () => void): void {
  let last = pagePathOf(location.pathname);
  const check = () => {
    const now = pagePathOf(location.pathname);
    if (now === last) return;
    last = now;
    onChange();
  };
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      const result = original.apply(this, args);
      check();
      return result;
    };
  }
  window.addEventListener('popstate', check);
  // An extension cannot see the page's own calls to history, only this event.
  if (__EXTENSION__) window.navigation?.addEventListener('currententrychange', check);
}

class Widget {
  private mountPoint: HTMLElement | null = null;
  private host: HTMLElement | null = null;
  private session: Session | null = null;
  private navigation = 0;
  private views = 0;
  /** From the project's settings in the dashboard. */
  autoScreenshot = true;
  /** The site card has no picture yet: take one screenshot once someone is signed in. */
  needsPreview = false;
  /** The team has connected an account for videos. */
  canRecord = false;
  /** Who the sign-in button greets: "Continue as <name>". */
  knownMember: KnownMember | null = null;

  constructor(private readonly api: WidgetApi) {}

  private ensureMount(): { host: HTMLElement; mount: HTMLElement } {
    if (this.host && this.mountPoint) return { host: this.host, mount: this.mountPoint };
    const host = document.createElement(`${BRAND.slug}-root`);
    const shadow = host.attachShadow({ mode: __SHADOW_MODE__ });
    const style = document.createElement('style');
    style.textContent = STYLES;
    const mount = document.createElement('div');
    shadow.append(style, mount);
    document.body.appendChild(host);
    this.host = host;
    this.mountPoint = mount;
    return { host, mount };
  }

  /** Loads comments for the session; returns null when the session is no longer valid. */
  async loadComments(session: Session): Promise<ListCommentsResponse | null> {
    this.api.setToken(session.token);
    try {
      return await this.api.listComments(pagePathOf(location.pathname));
    } catch (err) {
      if (err instanceof WidgetApiError && SESSION_ENDED.has(err.code)) {
        clearSession(this.api.projectKey);
        this.api.setToken(null);
        return null;
      }
      throw err;
    }
  }

  /** Forgets the member on this site; the button to sign back in stays on this page. */
  signOut() {
    clearSession(this.api.projectKey);
    this.api.setToken(null);
    this.session = null;
    this.knownMember = loadKnownMember();
    this.showSignIn();
  }

  showApp(session: Session, { comments, unreadElsewhere = 0 }: ListCommentsResponse) {
    if (session.token !== this.session?.token) forgetViewers();
    this.session = session;
    const { host, mount } = this.ensureMount();
    render(
      <App
        // Every new list (another path) remounts the app with those comments.
        key={String(++this.views)}
        api={this.api}
        host={host}
        session={session}
        onSignOut={() => this.signOut()}
        onSignIn={() => this.signIn('comment')}
        initialComments={comments}
        initialElsewhere={unreadElsewhere}
        autoScreenshot={this.autoScreenshot}
        canRecord={this.canRecord}
        onSessionChange={(next) => {
          this.session = next;
          saveSession(this.api.projectKey, next);
        }}
      />,
      mount,
    );
    if (this.needsPreview) {
      this.needsPreview = false;
      this.takeSitePreview(host).catch(() => {
        // Only the site card misses it; the next visit tries again.
      });
    }
  }

  /** Once the page has settled, a screenshot of what is on screen goes to the site card. */
  private async takeSitePreview(host: HTMLElement) {
    if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
    await new Promise((r) => setTimeout(r, 1500));
    // A page opened to one comment is scrolled somewhere in the middle; the top shows the site.
    if (scrollY > 0 || document.visibilityState !== 'visible') return;
    // The card shows the site as on a computer, not from a phone, the responsive view or a narrow window.
    const width = window.innerWidth;
    if (width < SITE_PICTURE_MIN_WIDTH || (await captureContext(0))?.deviceType !== 'desktop') return;
    // An open sidebar pushes the page aside and would leave an empty strip.
    if (parseFloat(getComputedStyle(document.documentElement).marginLeft) > 0) return;
    const shot = await prepareScreenshot(await captureViewport(host, null, { left: 0, bottom: 0 }));
    const { screenshotPath } = await this.api.upload(shot);
    await this.api.sitePreview(screenshotPath, width);
  }

  /** Single-page navigation: fetch the new path's comments. A later navigation wins. */
  async onNavigate(): Promise<void> {
    const session = this.session;
    if (!session) return;
    this.needsPreview = false; // it was asked for on the home page
    const ticket = ++this.navigation;
    const comments = await this.loadComments(session);
    if (ticket !== this.navigation) return;
    if (comments) this.showApp(session, comments);
    else if (this.mountPoint) render(null, this.mountPoint);
  }

  showSignIn() {
    const { mount } = this.ensureMount();
    render(<SignInPrompt onSignIn={() => this.signIn()} member={this.knownMember} />, mount);
  }

  /** `mode` is what comes next: a guest who turns out to be on the team was about to comment. */
  async signIn(mode?: Mode): Promise<void> {
    const session = this.keepMember(await openMemberSignIn(this.api.projectKey));
    if (!session) return;
    if (mode) storeMode(mode);
    const comments = await this.loadComments(session);
    if (comments) this.showApp(session, comments);
  }

  /** Remembers a member who has just signed in, in place of a guest who may have been here before. */
  keepMember({ token, displayName, avatarUrl }: MemberSignIn): Session | null {
    if (tokenKind(token) !== 'member') return null;
    const session: Session = { token, kind: 'member' };
    if (displayName) {
      session.displayName = displayName;
      saveKnownMember(avatarUrl ? { name: displayName, avatarUrl } : { name: displayName });
    }
    if (avatarUrl) session.avatarUrl = avatarUrl;
    saveSession(this.api.projectKey, session);
    return session;
  }
}

/**
 * They came by a link of ours, or have been let in here before and were not turned away just
 * now. Anyone else is just visiting the site.
 */
function isInvited(projectKey: string): boolean {
  const params = new URLSearchParams(location.search);
  return params.has('review') || params.has(BRAND.slug) || (loadSession(projectKey) !== null && !isQuiet(projectKey));
}

/**
 * Starts the widget, unless nobody invited is looking: the code may stay on a public site, and
 * its visitors must not cost an API call each. For them it only leaves the way to sign in.
 * The extension runs only where a team member has turned it on, so there everyone is invited.
 */
async function boot(projectKey: string | undefined, invited: boolean = __EXTENSION__): Promise<Widget | null> {
  if (!projectKey) return null;
  if (!invited && !isInvited(projectKey)) {
    const signIn = () => {
      boot(projectKey, true)
        .then((widget) => widget?.signIn())
        .catch(() => {});
    };
    window.__stagepin = { version: VERSION, signIn };
    return null;
  }

  const api = new WidgetApi(__API_URL__, projectKey);
  // A host outside allowed_hosts gets no CORS headers, so this throws and we exit silently.
  // A page outside a site's path prefix (user.github.io/other-site) comes back disabled.
  const status = await api.boot().catch((err: unknown) => {
    // Without a session only a link of ours gets here, and nothing is left behind on the page.
    if (loadSession(projectKey)) setQuiet(projectKey, true);
    throw err;
  });
  setQuiet(projectKey, false);
  if (!status.enabled) return null;

  const widget = new Widget(api);
  widget.autoScreenshot = status.autoScreenshot !== false;
  widget.needsPreview = status.needsPreview === true;
  widget.canRecord = status.recording === true;
  window.__stagepin = {
    version: VERSION,
    signIn: () => {
      widget.signIn().catch(() => {});
    },
  };

  // The review token leaves the URL either way. Someone who already has a working session
  // (a member, or a guest who has given their name) keeps it when they open a review or
  // comment link; only without one is the token exchanged for a new guest session.
  const reviewToken = stripParam('review');
  // The link shows the site first; a link to one comment opens that comment by its #hash.
  if (reviewToken) storeMode('browse');
  // The site's link brings a member here with a code for their session. "signin" is from links
  // made before that, and asks for the button.
  const code = stripParam(BRAND.slug);
  // "Continue as <name>" only for a member who has signed in on this site in this browser
  // before; anyone else (a fresh or private window) sees the "Sign in" button.
  widget.knownMember = loadKnownMember();

  watchNavigation(() => {
    widget.onNavigate().catch(() => {});
  });

  // The code wins over whoever was here before. Late or used, it leaves the button to sign in.
  let session = (code && code !== 'signin' && widget.keepMember(await api.siteCode(code).catch(() => ({ token: '' })))) || loadSession(projectKey);
  let comments = session ? await widget.loadComments(session) : null;
  if (!comments && reviewToken) {
    try {
      const { token } = await api.guestSession(reviewToken);
      // A client passes on the link they came through.
      session = { token, kind: 'guest', shareToken: reviewToken };
      saveSession(projectKey, session);
      comments = await widget.loadComments(session);
    } catch {
      // Revoked or unknown link: nothing to show.
    }
  }
  // The team is asked to sign in also where they were a guest before; a reload brings that back.
  if (session && comments && (!code || session.kind === 'member')) {
    widget.showApp(session, comments);
  } else if (code || __EXTENSION__) {
    // Whoever turned the extension on here wants to comment: no code or link needed.
    widget.showSignIn();
  }
  // Otherwise: no session, render nothing.
  return widget;
}

function start() {
  // Embedded twice, or a page someone is recording: the widget around it goes on.
  if (window.__stagepin || window.name === RECORDING_FRAME) return;
  window.__stagepin = { version: VERSION, signIn: () => {} };
  const projectKey = __EXTENSION__ ? window.__stagepinProject : findScript()?.dataset.project;
  const run = () => {
    boot(projectKey).catch(() => {
      // Never break the host page: boot failures leave the page untouched.
    });
  };
  if (document.body) run();
  else document.addEventListener('DOMContentLoaded', run, { once: true });
}

try {
  start();
} catch {
  // Boot boundary: swallow everything.
}
