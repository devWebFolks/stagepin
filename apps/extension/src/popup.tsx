// What opens from the toolbar icon: one state, one thing to do.
import { BRAND } from '@stagepin/shared/brand';
import { siteAddress } from '@stagepin/shared/site';
import { render } from 'preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { findEnabled, findSite, patternFor, readState, type Enabled, type Message, type Pending, type Site } from './state';

type Page = { tabId: number; url: string; host: string };

type View =
  | { kind: 'signed-out' }
  | { kind: 'no-page'; sites: Site[] }
  | { kind: 'unknown'; page: Page }
  | { kind: 'script'; page: Page }
  | { kind: 'off'; page: Page; site: Enabled }
  | { kind: 'on'; page: Page; site: Enabled };

const dashboard = (path: string) => `${__DASHBOARD_URL__}${path}`;

function open(url: string) {
  void chrome.tabs.create({ url }).then(() => window.close());
}

/** The tab under the popup. Tests open the popup as a page and name the tab in the hash. */
async function currentPage(): Promise<Page | null> {
  const named = Number(location.hash.slice(1));
  const tab = named ? await chrome.tabs.get(named) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (tab?.id === undefined || !tab.url || !/^https?:/.test(tab.url) || tab.url.startsWith(dashboard('/'))) return null;
  return { tabId: tab.id, url: tab.url, host: new URL(tab.url).hostname };
}

/** Whether the page carries the head script already. */
async function hasScript(tabId: number): Promise<boolean> {
  try {
    const [found] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => document.querySelector('script[data-project][src*="review.js"]') !== null,
    });
    return found?.result === true;
  } catch {
    return false; // a page Chrome keeps extensions away from
  }
}

async function look(): Promise<View> {
  const [state, page] = await Promise.all([readState(), currentPage()]);
  if (page && (await hasScript(page.tabId))) return { kind: 'script', page };
  const on = page && findEnabled(state.enabled, page.url);
  if (page && on) return { kind: 'on', page, site: on };
  if (!state.sites) return { kind: 'signed-out' };
  if (!page) return { kind: 'no-page', sites: state.sites };
  const site = findSite(state.sites, page.url);
  return site ? { kind: 'off', page, site } : { kind: 'unknown', page };
}

function TurnOn({ page, site }: { page: Page; site: Enabled }) {
  const [refused, setRefused] = useState(false);
  const turnOn = async () => {
    setRefused(false);
    const pending: Pending = { tabId: page.tabId, enabled: site };
    // Not awaited: Chrome shows its prompt only straight after the click. If the prompt
    // closes this popup, the service worker finishes the job from `pending`.
    void chrome.storage.session.set({ pending });
    const allowed = await chrome.permissions.request({ origins: [patternFor(site.address)] }).catch(() => false);
    if (!allowed) {
      await chrome.storage.session.remove('pending');
      return setRefused(true);
    }
    await chrome.runtime.sendMessage<Message>({ type: 'enable', pending });
    window.close();
  };
  return (
    <>
      <h1>{site.name}</h1>
      <p>{site.address}</p>
      <button type="button" class="btn primary" onClick={turnOn}>
        Turn on comments
      </button>
      {refused ? (
        <p class="hint error" role="alert">
          Comments need access to this site. Try again and choose Allow.
        </p>
      ) : (
        <p class="hint">Chrome will ask for access to this site only.</p>
      )}
    </>
  );
}

function Body({ view }: { view: View }): ComponentChildren {
  switch (view.kind) {
    case 'signed-out':
      return (
        <>
          <h1>Comment on your sites without a script</h1>
          <p>Sign in to the dashboard, then open this again on a site.</p>
          <button type="button" class="btn primary" onClick={() => open(dashboard('/'))}>
            Sign in
          </button>
        </>
      );
    case 'no-page':
      return view.sites.length === 0 ? (
        <>
          <h1>Add your first site</h1>
          <p>Then open it and turn on comments here.</p>
          <button type="button" class="btn primary" onClick={() => open(dashboard('/projects'))}>
            Add a site
          </button>
        </>
      ) : (
        <>
          <h1>Open a site to comment</h1>
          <ul>
            {view.sites
              .filter((s) => s.addresses.length > 0)
              .map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => open(siteAddress(s.addresses[0]!, s.origins))}>
                    <strong>{s.name}</strong>
                    <span>{s.addresses[0]}</span>
                  </button>
                </li>
              ))}
          </ul>
        </>
      );
    case 'unknown':
      return (
        <>
          <h1>This site is not in {BRAND.name}</h1>
          <p>Add {view.page.host} in the dashboard, then come back to this tab.</p>
          <button type="button" class="btn primary" onClick={() => open(dashboard('/projects'))}>
            Open dashboard
          </button>
        </>
      );
    case 'script':
      return (
        <>
          <h1>{BRAND.name} is already here</h1>
          <p>{view.page.host} has the script in its head, so it works without the extension.</p>
        </>
      );
    case 'off':
      return <TurnOn page={view.page} site={view.site} />;
    case 'on':
      return (
        <>
          <p class="status">Comments are on</p>
          <h1>{view.site.name}</h1>
          <p>{view.site.address}</p>
          <button
            type="button"
            class="btn"
            onClick={async () => {
              await chrome.runtime.sendMessage<Message>({ type: 'disable', address: view.site.address, tabId: view.page.tabId });
              window.close();
            }}
          >
            Turn off
          </button>
        </>
      );
  }
}

function Popup() {
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    const update = () => void look().then(setView);
    update();
    // The list of sites can arrive from the dashboard while this is open.
    chrome.storage.local.onChanged.addListener(update);
    return () => chrome.storage.local.onChanged.removeListener(update);
  }, []);
  return (
    <>
      <header>
        <span class="logo">
          <img src="icons/48.png" alt="" />
          <img class="name" src="wordmark.svg" alt={BRAND.name} />
        </span>
        {view && view.kind !== 'signed-out' && (
          <button
            type="button"
            class="link"
            onClick={() => open(dashboard(view.kind === 'on' || view.kind === 'off' ? `/projects/${view.site.siteId}` : '/projects'))}
          >
            Dashboard
          </button>
        )}
      </header>
      <main>{view && <Body view={view} />}</main>
    </>
  );
}

render(<Popup />, document.getElementById('root')!);
