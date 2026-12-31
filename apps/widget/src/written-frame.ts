// Part of review-record.js. Some sites forbid showing their pages in a frame (X-Frame-Options,
// frame-ancestors), also in one of their own. There the next page is fetched and written into an
// empty frame of this page, under its own address, so that its scripts and links work as usual.

export type Fetched = { url: string; html: string };

/** Null when there is no page to show: another site, a file, no connection. */
export async function fetchPage(url: string): Promise<Fetched | null> {
  try {
    const res = await fetch(url, { headers: { Accept: 'text/html' }, cache: 'no-cache' });
    if (new URL(res.url).origin !== location.origin || !res.headers.get('Content-Type')?.includes('html')) return null;
    let html = await res.text();
    // The frame lives by this page's content policy. What the next page's own policy lets run by a one-time mark gets ours.
    const mine = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
    const theirs = /'nonce-([^']+)'/.exec(res.headers.get('Content-Security-Policy') ?? '')?.[1];
    if (mine && theirs) html = html.replaceAll(`nonce="${theirs}"`, `nonce="${mine}"`);
    return { url: res.url + new URL(url).hash, html };
  } catch {
    return null;
  }
}

/** For a new frame each time: scripts of two pages would meet in the same window. */
export function writePage(frame: HTMLIFrameElement, box: Element, { url, html }: Fetched): Promise<void> {
  return new Promise((resolve) => {
    frame.srcdoc = '<p>'; // a frame that has never loaded anything does not tell where its links lead
    frame.onload = () => {
      frame.onload = null;
      const win = frame.contentWindow!;
      const doc = win.document;
      doc.open(); // takes over this page's address, which may then be changed within the site
      win.history.replaceState(null, '', url);
      doc.write(html);
      doc.close();
      const { hash } = new URL(url);
      if (hash) win.addEventListener('load', () => doc.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView());
      resolve();
    };
    box.append(frame);
  });
}
