import { render } from 'preact';
import { BRAND } from '@stagepin/shared/brand';
import type { CommentDTO, WidgetVersionsResponse } from '@stagepin/shared/schemas';
import { WidgetApi, WidgetApiError } from './api';
import { App, SignInPrompt } from './app';
import { warmUpContext } from './context';
import { hintDone } from './onboarding';
import { clearSession, loadKnownMember, loadSession, saveKnownMember, saveSession, tokenKind, type KnownMember, type Session } from './session';
import { openMemberSignIn } from './signin';
import { STYLES } from './styles';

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
  let last = location.pathname;
  const check = () => {
    if (location.pathname === last) return;
    last = location.pathname;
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
}

class Widget {
  private mountPoint: HTMLElement | null = null;
  private host: HTMLElement | null = null;
  private session: Session | null = null;
  private navigation = 0;
  /** Members only: the project's versions, and the one on screen (null: the current one). */
  private versions: WidgetVersionsResponse | null = null;
  private viewing: number | null = null;
  /** Set when a review link has just started a guest session. */
  firstRun = false;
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
  async loadComments(session: Session): Promise<CommentDTO[] | null> {
    this.api.setToken(session.token);
    try {
      return (await this.api.listComments(location.pathname)).comments;
    } catch (err) {
      if (err instanceof WidgetApiError && SESSION_ENDED.has(err.code)) {
        clearSession(this.api.projectKey);
        this.api.setToken(null);
        return null;
      }
      throw err;
    }
  }

  /** The team can look back at earlier versions; guests only ever see the current one. */
  async loadVersions(session: Session, wanted: number | null): Promise<void> {
    if (session.kind !== 'member') return;
    this.api.setToken(session.token);
    try {
      this.versions = await this.api.versions();
    } catch {
      this.versions = null;
    }
    const known = this.versions?.versions.some((v) => v.number === wanted);
    this.viewing = known && wanted !== this.versions?.current ? wanted : null;
    this.api.setVersion(this.viewing);
  }

  /** A guest gets the current round and whether they approved it. Without it there is no Approve button. */
  async loadRound(session: Session): Promise<void> {
    if (session.kind !== 'guest') return;
    this.api.setToken(session.token);
    this.versions = await this.api.versions().catch(() => null);
  }

  /** Switches the version on screen and reloads this page's comments for it. */
  async showVersion(number: number | null): Promise<void> {
    const session = this.session;
    if (!session) return;
    this.viewing = number === this.versions?.current ? null : number;
    this.api.setVersion(this.viewing);
    const comments = await this.loadComments(session);
    if (comments) this.showApp(session, comments);
  }

  showApp(session: Session, comments: CommentDTO[]) {
    const { host, mount } = this.ensureMount();
    this.session = session;
    render(
      <App
        // A new path or version remounts the app with those comments.
        key={`${location.pathname}#${this.viewing ?? 'current'}`}
        api={this.api}
        host={host}
        session={session}
        versions={this.versions}
        viewing={this.viewing}
        onVersion={(n) => {
          this.showVersion(n).catch(() => {});
        }}
        initialComments={comments}
        onApproval={(approval) => {
          // Kept here too, because moving to another page remounts the app.
          if (this.versions) this.versions = { ...this.versions, approval };
        }}
        firstRun={this.firstRun}
        onSessionChange={(next) => {
          this.session = next;
          saveSession(this.api.projectKey, next);
        }}
      />,
      mount,
    );
    this.firstRun = false;
  }

  /** Single-page navigation: fetch the new path's comments. A later navigation wins. */
  async onNavigate(): Promise<void> {
    const session = this.session;
    if (!session) return;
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

  async signIn(): Promise<void> {
    const { token, displayName, avatarUrl } = await openMemberSignIn(this.api.projectKey);
    if (tokenKind(token) !== 'member') return;
    const session: Session = { token, kind: 'member' };
    if (displayName) {
      session.displayName = displayName;
      saveKnownMember(avatarUrl ? { name: displayName, avatarUrl } : { name: displayName });
    }
    if (avatarUrl) session.avatarUrl = avatarUrl;
    saveSession(this.api.projectKey, session);
    await this.loadVersions(session, null);
    const comments = await this.loadComments(session);
    if (comments) this.showApp(session, comments);
  }
}

async function boot(script: HTMLScriptElement | null): Promise<void> {
  const projectKey = script?.dataset.project;
  if (!projectKey) return;

  const api = new WidgetApi(__API_URL__, projectKey);
  // A host outside allowed_hosts gets no CORS headers, so this throws and we exit silently.
  const status = await api.boot();
  if (!status.enabled) return;

  warmUpContext();
  const widget = new Widget(api);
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
  const wantsSignIn = stripParam(BRAND.slug) === 'signin';
  // The dashboard's "Open site" link names the member, for "Continue as <name>". It is only
  // a label: signing in still goes through the dashboard popup.
  const asName = stripParam(`${BRAND.slug}-as`)?.trim().slice(0, 80);
  const known = loadKnownMember();
  widget.knownMember = asName ? (known?.name === asName ? known : { name: asName }) : known;
  // Links from the dashboard to a comment in an earlier version open that version.
  const wantedVersion = Number(stripParam(`${BRAND.slug}-version`)) || null;

  watchNavigation(() => {
    widget.onNavigate().catch(() => {});
  });

  let session = loadSession(projectKey);
  if (session) await widget.loadVersions(session, wantedVersion);
  // A guest's round does not change which comments load, so the two go together.
  const load = async (s: Session) => (await Promise.all([widget.loadComments(s), widget.loadRound(s)]))[0];
  let comments = session ? await load(session) : null;
  if (!comments && reviewToken) {
    try {
      const { token } = await api.guestSession(reviewToken);
      session = { token, kind: 'guest' };
      widget.firstRun = !hintDone();
      saveSession(projectKey, session);
      comments = await load(session);
    } catch {
      // Revoked or unknown link: nothing to show.
    }
  }
  // "Open site" in the dashboard asks for the team's own session, also where the review
  // link was tried before; a reload brings the guest session back.
  if (wantsSignIn && session?.kind !== 'member') {
    widget.showSignIn();
  } else if (session && comments) {
    widget.showApp(session, comments);
  } else if (wantsSignIn) {
    widget.showSignIn();
  }
  // Otherwise: no session, render nothing.
}

function start() {
  if (window.__stagepin) return; // embedded twice
  window.__stagepin = { version: VERSION, signIn: () => {} };
  const script = findScript();
  const run = () => {
    boot(script).catch(() => {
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
