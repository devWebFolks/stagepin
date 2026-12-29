// What the extension remembers, and the messages between its parts.
import { siteMatchesUrl, splitSite, type SiteOrigins } from '@stagepin/shared/site';

/** A site from the dashboard, cut down to what the extension needs. */
export type Site = { id: string; name: string; projectKey: string; addresses: string[]; origins?: SiteOrigins };

/** An address where comments are on: "host" or "host/path", as listed in the dashboard. */
export type Enabled = { address: string; siteId: string; name: string; projectKey: string };

export type State = {
  /** Null until someone signs in to the dashboard in this browser. */
  sites: Site[] | null;
  enabled: Enabled[];
};

export type Message =
  // From the dashboard page: the sites of the person signed in there, or null after signing out.
  | { type: 'sites'; sites: Site[] | null }
  // From the dashboard page: it has put a new version into the extension's folder.
  | { type: 'restart' }
  // From the dashboard page, which Chrome does not let link to its own pages.
  | { type: 'open-extensions' }
  // From a site where comments are on.
  | { type: 'start' }
  | { type: 'load'; file: string }
  // From the popup.
  | { type: 'enable'; pending: Pending }
  | { type: 'disable'; address: string; tabId: number };

/** What the popup was turning on when Chrome asked for access. */
export type Pending = { tabId: number; enabled: Enabled };

export async function readState(): Promise<State> {
  const { sites = null, enabled = [] } = await chrome.storage.local.get<Partial<State>>(['sites', 'enabled']);
  return { sites, enabled };
}

export const hostOf = (address: string) => splitSite(address).host;

/** Permissions and registered scripts work on whole hosts; the path is checked by findEnabled. */
export const patternFor = (address: string) => `*://${hostOf(address)}/*`;

/** The longest address wins: user.github.io/site over user.github.io. */
function longestMatch<T>(items: { address: string; value: T }[], url: string): { address: string; value: T } | null {
  return items.filter((i) => siteMatchesUrl(i.address, url)).sort((a, b) => b.address.length - a.address.length)[0] ?? null;
}

export function findEnabled(enabled: Enabled[], url: string): Enabled | null {
  return longestMatch(enabled.map((value) => ({ address: value.address, value })), url)?.value ?? null;
}

/** The dashboard's site for this page, ready to be turned on. */
export function findSite(sites: Site[], url: string): Enabled | null {
  const match = longestMatch(sites.flatMap((value) => value.addresses.map((address) => ({ address, value }))), url);
  if (!match) return null;
  const { id, name, projectKey } = match.value;
  return { address: match.address, siteId: id, name, projectKey };
}
