import { render } from 'preact';
import { BRAND } from '@stagepin/shared/brand';
import { WidgetApi } from './api';
import { App } from './app';
import { loadToken } from './session';
import { STYLES } from './styles';

const VERSION = '0.0.0-m0';

// document.currentScript is only available while the script first runs.
function findScript(): HTMLScriptElement | null {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement && current.dataset.project) return current;
  return document.querySelector<HTMLScriptElement>('script[data-project]');
}

async function boot(script: HTMLScriptElement | null): Promise<void> {
  const projectKey = script?.dataset.project;
  if (!projectKey) return;

  const api = new WidgetApi(__API_URL__, projectKey);
  // A host outside allowed_hosts gets no CORS headers, so this throws and we exit silently.
  const status = await api.boot();
  if (!status.enabled) return;

  const token = loadToken(projectKey);
  if (!token) return; // visitors without a session see nothing
  api.setToken(token);

  const { comments } = await api.listComments(location.pathname);

  const host = document.createElement(`${BRAND.slug}-root`);
  const shadow = host.attachShadow({ mode: __SHADOW_MODE__ });
  const style = document.createElement('style');
  style.textContent = STYLES;
  const mount = document.createElement('div');
  shadow.append(style, mount);
  document.body.appendChild(host);

  render(<App api={api} host={host} initialComments={comments} />, mount);
}

function start() {
  if (window.__stagepin) return; // embedded twice
  window.__stagepin = { version: VERSION };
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
