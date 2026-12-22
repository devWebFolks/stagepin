// Runs on the dashboard. Asks the API for the sites of the person signed in there, as the
// dashboard itself does, and passes the list to the extension. The session stays in the page.
import { BRAND } from '@stagepin/shared/brand';
import type { ProjectsResponse } from '@stagepin/shared/schemas';
import type { Message, Site } from './state';

declare const __API_URL__: string;

/** Keep in step with SESSION_KEY in apps/dashboard/src/api.ts. */
const SESSION_KEY = `${BRAND.slug}:dashboard-session`;
const WATCH_MS = 2000;

// Lets the dashboard show that the extension is here.
document.documentElement.dataset.stagepinExtension = chrome.runtime.getManifest().version;

const report = (sites: Site[] | null) => chrome.runtime.sendMessage<Message>({ type: 'sites', sites });

async function sync(): Promise<void> {
  const session = localStorage.getItem(SESSION_KEY);
  if (!session) return void (await report(null));
  const res = await fetch(`${__API_URL__}/v1/projects`, { headers: { Authorization: `Bearer ${session}` } });
  if (res.status === 401) return void (await report(null));
  if (!res.ok) return; // keep the last known list
  const { projects } = (await res.json()) as ProjectsResponse;
  await report(
    projects
      .filter((p) => !p.archivedAt)
      .map((p) => ({ id: p.id, name: p.name, projectKey: p.publicKey, addresses: p.allowedHosts })),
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
