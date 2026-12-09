import { render } from 'preact';
import { BRAND } from '@stagepin/shared/brand';
import type { CommentDTO } from '@stagepin/shared/schemas';
import { WidgetApi, WidgetApiError } from './api';
import { App, SignInPrompt } from './app';
import { clearSession, loadSession, saveSession, tokenKind, type Session } from './session';
import { openMemberSignIn } from './signin';
import { STYLES } from './styles';

const VERSION = '0.1.0-m1';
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

class Widget {
  private mountPoint: HTMLElement | null = null;
  private host: HTMLElement | null = null;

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
    render(
      <App
        api={this.api}
        host={host}
        session={session}
        initialComments={comments}
        onSessionChange={(next) => saveSession(this.api.projectKey, next)}
      />,
      mount,
    );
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

  const widget = new Widget(api);
  window.__stagepin = {
    version: VERSION,
    signIn: () => {
      widget.signIn().catch(() => {});
    },
  };

  // A review link is exchanged for a guest session, then removed from the URL.
  const reviewToken = stripParam('review');
  if (reviewToken) {
    try {
      const { token } = await api.guestSession(reviewToken);
      saveSession(projectKey, { token, kind: 'guest' });
    } catch {
      // Revoked or unknown link: fall through to any stored session.
    }
  }
  const wantsSignIn = stripParam(BRAND.slug) === 'signin';

  const session = loadSession(projectKey);
  const comments = session ? await widget.loadComments(session) : null;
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
