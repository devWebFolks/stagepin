import { render } from 'preact';
import { BRAND } from '@stagepin/shared/brand';
import type { CommentDTO } from '@stagepin/shared/schemas';
import { WidgetApi, WidgetApiError } from './api';
import { App, SignInPrompt } from './app';
import { warmUpContext } from './context';
import { clearSession, loadSession, saveSession, tokenKind, type Session } from './session';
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

  showApp(session: Session, comments: CommentDTO[]) {
    const { host, mount } = this.ensureMount();
    this.session = session;
    render(
      <App
        // A new path remounts the app with that page's comments.
        key={location.pathname}
        api={this.api}
        host={host}
        session={session}
        initialComments={comments}
        onSessionChange={(next) => {
          this.session = next;
          saveSession(this.api.projectKey, next);
        }}
      />,
      mount,
    );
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
    render(<SignInPrompt onSignIn={() => this.signIn()} />, mount);
  }

  async signIn(): Promise<void> {
    const token = await openMemberSignIn(this.api.projectKey);
    if (tokenKind(token) !== 'member') return;
    const session: Session = { token, kind: 'member' };
    saveSession(this.api.projectKey, session);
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

  watchNavigation(() => {
    widget.onNavigate().catch(() => {});
  });

  let session = loadSession(projectKey);
  let comments = session ? await widget.loadComments(session) : null;
  if (!comments && reviewToken) {
    try {
      const { token } = await api.guestSession(reviewToken);
      session = { token, kind: 'guest' };
      saveSession(projectKey, session);
      comments = await widget.loadComments(session);
    } catch {
      // Revoked or unknown link: nothing to show.
    }
  }
  if (session && comments) {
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
