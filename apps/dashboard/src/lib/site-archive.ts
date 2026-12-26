import { unzip, type UnzipFileInfo } from 'fflate';
import { isPage, isText, SITE_MAX_FILES, SITE_PACK_MAX_BYTES, SITE_UNPACKED_MAX_BYTES, siteFileType, type PackedFile, type PackIndex } from '@stagepin/shared/site-pack';
import { WIDGET_URL } from '../api';

// Unpacks a site's .zip in the browser, so that no server of ours ever opens one, and packs what
// belongs to a site again. Loaded only when somebody picks an archive.

/** What to tell the person about an archive that will not do. */
export class ArchiveError extends Error {
  override name = 'ArchiveError';
}

export type SiteFiles = {
  files: Map<string, Uint8Array>;
  /** Names left out because a site has no use for such files. */
  skipped: string[];
};

const MB = 1024 * 1024;

/** Archives made on a Mac hold UTF-8 names without saying so, and they come out as Latin-1. */
function readName(name: string): string {
  if (!/[\u0080-\u00ff]/.test(name) || /[^\u0000-\u00ff]/.test(name)) return name;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(name, (ch) => ch.charCodeAt(0)));
  } catch {
    return name;
  }
}

/** The name as a plain path inside the site; null when it points out of it. */
function cleanPath(name: string): string | null {
  const parts = readName(name).replace(/\\/g, '/').normalize('NFC').split('/').filter((p) => p !== '' && p !== '.');
  return parts.length === 0 || parts.includes('..') ? null : parts.join('/');
}

/** What the system or a tool put there. Hidden files too: .env and .git hold secrets, not pages. */
const isJunk = (path: string) =>
  path.split('/').some((part) => part === '__MACOSX' || part === 'node_modules' || (part.startsWith('.') && part !== '.well-known')) || /(^|\/)(thumbs\.db|desktop\.ini)$/i.test(path);

export async function readArchive(file: File): Promise<SiteFiles> {
  if (!/\.zip$/i.test(file.name)) throw new ArchiveError('Choose a .zip file');
  if (file.size > SITE_UNPACKED_MAX_BYTES) throw new ArchiveError(`The archive is too large. A site can take up to ${SITE_PACK_MAX_BYTES / MB} MB.`);
  const skipped: string[] = [];
  let count = 0;
  let bytes = 0;
  let tooMuch = false;
  // Decided before anything is unpacked, by what the archive says of itself.
  const filter = (entry: UnzipFileInfo): boolean => {
    if (/[\\/]$/.test(entry.name)) return false;
    const path = cleanPath(entry.name);
    if (path === null || isJunk(path)) return false;
    if (!siteFileType(path)) {
      skipped.push(path);
      return false;
    }
    count += 1;
    bytes += entry.originalSize;
    if (count > SITE_MAX_FILES || bytes > SITE_UNPACKED_MAX_BYTES) tooMuch = true;
    return !tooMuch;
  };
  const data = new Uint8Array(await file.arrayBuffer());
  let unpacked: Record<string, Uint8Array>;
  try {
    unpacked = await new Promise((resolve, reject) => unzip(data, { filter }, (err, out) => (err ? reject(err) : resolve(out))));
  } catch {
    throw new ArchiveError('This archive did not open. Zip the site again, without a password.');
  }
  if (tooMuch) {
    throw new ArchiveError(count > SITE_MAX_FILES ? `The site has too many files. Up to ${SITE_MAX_FILES} fit.` : `The site is too large. It can take up to ${SITE_UNPACKED_MAX_BYTES / MB} MB unpacked.`);
  }
  // An archive may lie about how much is in it.
  if (Object.values(unpacked).reduce((n, body) => n + body.length, 0) > SITE_UNPACKED_MAX_BYTES) throw new ArchiveError('The site is too large.');
  const files = new Map(Object.entries(unpacked).map(([name, body]) => [cleanPath(name)!, body]));
  return { files: siteRoot(files), skipped };
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const depth = (path: string) => path.split('/').length;
/** Pages of a project's source code load scripts that only its build tool understands. */
const isSource = (html: Uint8Array) => /<script[^>]+src=["'][^"']+\.(?:tsx?|jsx|vue|svelte)["']/i.test(latin1(html));

/** The site alone: from the folder with its home page, which people often zip together with what is around it. */
function siteRoot(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const pages = [...files.keys()].filter(isPage).sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  const homes = pages.filter((path) => /(^|\/)index\.html?$/i.test(path));
  const home = homes.find((path) => !isSource(files.get(path)!)) ?? (homes.length === 0 && pages.length === 1 ? pages[0] : undefined);
  if (!home) {
    throw new ArchiveError(
      homes.length > 0
        ? 'This is the source code of the site. Upload its build, usually the “dist” or “build” folder.'
        : pages.length > 0
          ? 'There is no index.html in this archive. Name the home page index.html and zip the site again.'
          : 'There are no pages in this archive. It needs an index.html, as in a site’s export or build folder.',
    );
  }
  const root = folderOf(home);
  const site = new Map<string, Uint8Array>();
  for (const [path, body] of files) if (path.startsWith(root)) site.set(path.slice(root.length), body);
  // The home page answers under one name, whatever it was called.
  if (!site.has('index.html')) site.set('index.html', files.get(home)!);
  return site;
}

/** Bytes as text with one character each, so that a place in the text is a place in the file, in any encoding. */
const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

const HEAD = /<head(?:\s[^>]*)?>/i;
const OLD_SNIPPET = /<script\b[^>]*\bdata-project=["']?proj_[A-Za-z0-9]{16}\b[^>]*>\s*<\/script>/gi;

/** The page with the widget in its head, in place of a snippet it may have come with. */
export function addWidget(page: Uint8Array, publicKey: string): Uint8Array<ArrayBuffer> {
  const snippet = `<script defer src="${WIDGET_URL}" data-project="${publicKey}"></script>`;
  // windows-1252 is what "latin1" means to a browser: a match gives a place, and the bytes come from the page itself.
  const text = latin1(page);
  const cuts: [from: number, to: number, put: string][] = [...text.matchAll(OLD_SNIPPET)].map((m) => [m.index, m.index + m[0].length, '']);
  const spot = HEAD.exec(text) ?? /<html(?:\s[^>]*)?>/i.exec(text) ?? /<!doctype[^>]*>/i.exec(text);
  const at = spot ? spot.index + spot[0].length : 0;
  cuts.push([at, at, snippet]);
  cuts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Uint8Array[] = [];
  let from = 0;
  for (const [start, end, put] of cuts) {
    out.push(page.subarray(from, start), new TextEncoder().encode(put));
    from = end;
  }
  out.push(page.subarray(from));
  const whole = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of out) {
    whole.set(p, offset);
    offset += p.length;
  }
  return whole;
}

async function gzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** One file to upload: see site-pack.ts for what is in it. */
export async function packSite({ files }: SiteFiles, publicKey: string): Promise<{ pack: Blob; indexStart: number }> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const places = new Map<string, PackedFile>();
  let start = 0;
  for (const [path, original] of files) {
    const body = isPage(path) ? addWidget(original, publicKey) : (original as Uint8Array<ArrayBuffer>);
    const small = isText(path) ? await gzip(body) : body;
    const zipped = small.length < body.length;
    const bytes = zipped ? small : body;
    places.set(path, [start, bytes.length, zipped ? 1 : 0]);
    parts.push(bytes);
    start += bytes.length;
  }
  const index: PackIndex = { files: Object.fromEntries(places) };
  if ([...files.keys()].filter(isPage).length === 1) index.singlePage = true;
  const pack = new Blob([...parts, JSON.stringify(index)], { type: 'application/octet-stream' });
  if (pack.size > SITE_PACK_MAX_BYTES) {
    throw new ArchiveError(`The site takes ${Math.ceil(pack.size / MB)} MB, and up to ${SITE_PACK_MAX_BYTES / MB} MB fit. Make its videos and pictures smaller.`);
  }
  return { pack, indexStart: start };
}
