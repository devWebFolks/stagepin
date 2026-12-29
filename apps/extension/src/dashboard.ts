// Runs on the dashboard. Asks the API for the sites of the person signed in there, as the
// dashboard itself does, and passes the list to the extension. The session stays in the page.
import { BRAND } from '@stagepin/shared/brand';
import { inRegion } from '@stagepin/shared/region';
import type { ProjectsResponse } from '@stagepin/shared/schemas';
import type { Message, Site } from './state';

declare const __API_URL__: string;
declare const __API_REGION__: string;

/** Keep in step with SESSION_KEY in apps/dashboard/src/api.ts. */
const SESSION_KEY = `${BRAND.slug}:dashboard-session`;
const WATCH_MS = 2000;

// Lets the dashboard show that the extension is here.
document.documentElement.dataset.stagepinExtension = chrome.runtime.getManifest().version;

// What the dashboard asks for (askExtension in apps/dashboard/src/lib/extension.ts). The answer tells
// it that this version knows how. After a restart this script runs in the page once more, and the
// old copy, which cannot reach the extension any longer, has to stay silent.
document.documentElement.addEventListener('stagepin:extension', (e) => {
  const type = (e as CustomEvent<unknown>).detail;
  if (!chrome.runtime?.id || (type !== 'restart' && type !== 'open-extensions')) return;
  e.preventDefault();
  void chrome.runtime.sendMessage<Message>({ type }).catch(() => undefined);
});

const report = (sites: Site[] | null) => chrome.runtime.sendMessage<Message>({ type: 'sites', sites });

async function sync(): Promise<void> {
  const session = localStorage.getItem(SESSION_KEY);
  if (!session) return void (await report(null));
  const res = await fetch(inRegion(`${__API_URL__}/v1/projects`, __API_REGION__), { headers: { Authorization: `Bearer ${session}` } });
  if (res.status === 401) return void (await report(null));
  if (!res.ok) return; // keep the last known list
  const { projects } = (await res.json()) as ProjectsResponse;
  await report(
    projects
      .filter((p) => !p.archivedAt && p.plan !== 'free') // the extension is part of Unlimited
      .map((p) => ({ id: p.id, name: p.name, projectKey: p.publicKey, addresses: p.allowedHosts, ...(p.origins ? { origins: p.origins } : {}) })),
  );
}

const quietly = () => void sync().catch(() => undefined);

// Signing in or out and adding a site happen without a page load.
let seen = '';
const watch = () => {
  const now = `${localStorage.getItem(SESSION_KEY) ?? ''} ${location.pathname}`;
  if (now === seen) return;
  seen = now;
  quietly();
};
watch();
setInterval(() => {
  if (!document.hidden) watch();
}, WATCH_MS);

// Someone goes from the dashboard to the site: take the addresses they have just edited along.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) quietly();
});
