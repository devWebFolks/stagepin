/** The same from a page on the web; null when it does not open. */
export async function fetchPreviewImage(address: string): Promise<string | null> {
  try {
    const res = await fetch(address, { headers: { Accept: 'text/html' }, signal: AbortSignal.timeout(5000) });
    return res.ok ? findPreviewImage(await res.text(), new URL(address)) : null;
  } catch {
    return null;
  }
}

/** The page's sharing picture (og:image, else twitter:image) as an absolute https address. */
export function findPreviewImage(html: string, page: URL): string | null {
  const head = html.slice(0, 200_000);
  for (const name of ['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image']) {
    for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
      const key = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
      if (key !== name) continue;
      const content = /\bcontent\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.trim();
      if (!content) continue;
      try {
        const url = new URL(content.replace(/&amp;/g, '&'), page);
        if (url.protocol === 'https:' && url.toString().length <= 2000) return url.toString();
      } catch {
        // A broken address: try the next tag.
      }
    }
  }
  return null;
}
