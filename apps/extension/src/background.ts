// Service worker: keeps the list of sites, and puts the widget on the ones that are turned on.
import { findEnabled, hostOf, patternFor, readState, type Enabled, type Message, type Pending, type Site } from './state';

const WIDGET_FILES = new Set(['review.js', 'review-capture.js', 'review-heic.js', 'review-share.js', 'review-record.js']);

const scriptId = (host: string) => `site:${host}`;

/** Changes to the state run one after another, so that none is lost. */
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/** Saves the list and brings Chrome's registered scripts in line with it: one per host. */
async function saveEnabled(enabled: Enabled[]): Promise<void> {
  await chrome.storage.local.set({ enabled });
  const wanted = new Map(enabled.map((e) => [scriptId(hostOf(e.address)), patternFor(e.address)]));
  const present = new Set((await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id));
  const stale = [...present].filter((id) => !wanted.has(id));
  if (stale.length > 0) await chrome.scripting.unregisterContentScripts({ ids: stale });
  const missing = [...wanted].filter(([id]) => !present.has(id));
  if (missing.length > 0) {
    await chrome.scripting.registerContentScripts(
      missing.map(([id, pattern]) => ({
        id,
        matches: [pattern],
        js: ['content.js'],
        runAt: 'document_idle' as const,
        // The widget's Responsive view opens the page once more in a frame.
        allFrames: true,
      })),
    );
  }
}

const enable = ({ tabId, enabled }: Pending) =>
  inOrder(async () => {
    if (!(await chrome.permissions.contains({ origins: [patternFor(enabled.address)] }))) return;
    await chrome.storage.session.remove('pending');
    const state = await readState();
    await saveEnabled([...state.enabled.filter((e) => e.address !== enabled.address), enabled]);
    // The page that is open now; the registered script takes care of the next ones.
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }).catch(() => undefined);
  });

const disable = (address: string, tabId: number) =>
  inOrder(async () => {
    const { enabled } = await readState();
    const rest = enabled.filter((e) => e.address !== address);
    await saveEnabled(rest);
    // Give the access back, unless another address on the same host still needs it.
    if (!rest.some((e) => hostOf(e.address) === hostOf(address))) {
      // Fails for access granted at install, which only the test build has.
      await chrome.permissions.remove({ origins: [patternFor(address)] }).catch(() => false);
    }
    // The widget has moved parts of the page around; a reload takes it all away.
    await chrome.tabs.reload(tabId).catch(() => undefined);
  });

const saveSites = (sites: Site[] | null) =>
  inOrder(async () => {
    await chrome.storage.local.set({ sites });
    if (!sites) return;
    // A site that was deleted, archived or lost this address would not start anyway.
    const { enabled } = await readState();
    const kept = enabled.flatMap((e) => {
      const site = sites.find((s) => s.id === e.siteId && s.addresses.includes(e.address));
      return site ? [{ ...e, name: site.name, projectKey: site.projectKey }] : [];
    });
    await saveEnabled(kept);
  });

type Sender = chrome.runtime.MessageSender;

/** Runs a packaged file in the frame that asked for it, in the same isolated world. */
async function runFile(sender: Sender, file: string): Promise<void> {
  if (sender.tab?.id === undefined || !WIDGET_FILES.has(file)) throw new Error('Unknown file');
  await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] }, files: [file] });
}

async function handle(message: Message, sender: Sender): Promise<unknown> {
  const url = sender.url ?? '';
  switch (message.type) {
    case 'sites':
      if (url.startsWith(`${__DASHBOARD_URL__}/`)) await saveSites(message.sites);
      return null;
    case 'restart':
      // Reads the folder again. The sites that are turned on stay, see onInstalled below.
      if (url.startsWith(`${__DASHBOARD_URL__}/`)) chrome.runtime.reload();
      return null;
    case 'open-extensions':
      if (url.startsWith(`${__DASHBOARD_URL__}/`)) await chrome.tabs.create({ url: 'chrome://extensions', ...(sender.tab ? { index: sender.tab.index + 1 } : {}) });
      return null;
    case 'start': {
      const site = findEnabled((await readState()).enabled, url);
      if (site && sender.tab?.id !== undefined && !sender.frameId) {
        await chrome.action.setBadgeBackgroundColor({ color: '#1f5fe0' });
        await chrome.action.setBadgeText({ tabId: sender.tab.id, text: 'on' }).catch(() => undefined);
      }
      return site?.projectKey ?? null;
    }
    case 'load':
      await runFile(sender, message.file);
      return true;
  }
  // The rest turns sites on and off: only the extension's own popup may ask for that.
  if (!url.startsWith(chrome.runtime.getURL(''))) return null;
  if (message.type === 'enable') await enable(message.pending);
  else await disable(message.address, message.tabId);
  return null;
}

chrome.runtime.onMessage.addListener((message: Message, sender, respond) => {
  handle(message, sender).then(respond, () => respond(null));
  return true; // the answer comes later
});

// Chrome can close the popup while it asks for access, so the rest happens here.
chrome.permissions.onAdded.addListener(async () => {
  const { pending } = await chrome.storage.session.get<{ pending?: Pending }>('pending');
  if (pending) await enable(pending);
});

// Access can also be taken away in Chrome's own settings.
chrome.permissions.onRemoved.addListener(() =>
  inOrder(async () => {
    const { enabled } = await readState();
    const allowed = await Promise.all(enabled.map((e) => chrome.permissions.contains({ origins: [patternFor(e.address)] })));
    await saveEnabled(enabled.filter((_, i) => allowed[i]));
  }),
);

/** Chrome starts content scripts only on the next load of a page, and the dashboard that sent people here is open already. */
async function greetDashboard(): Promise<void> {
  const [script] = chrome.runtime.getManifest().content_scripts ?? [];
  if (!script?.matches || !script.js) return;
  const files = script.js;
  const tabs = await chrome.tabs.query({ url: script.matches });
  await Promise.all(
    tabs.map(({ id }) => id !== undefined && chrome.scripting.executeScript({ target: { tabId: id }, files }).catch(() => undefined)),
  );
}

chrome.runtime.onInstalled.addListener(() => {
  // An update of the extension drops the registered scripts.
  void inOrder(async () => saveEnabled((await readState()).enabled));
  void greetDashboard().catch(() => undefined);
});

// Pages of other sites have no business with the list of sites.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
