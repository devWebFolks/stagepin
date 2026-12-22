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
