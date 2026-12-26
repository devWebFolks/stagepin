// A site uploaded as a .zip. The dashboard unpacks it in the browser and packs the files again into
// one "pack": the files one after another, then an index in JSON that says where each one is. The
// API keeps the pack as bytes and never looks inside; the worker in apps/sites serves single files.

/** As much as Supabase's free plan takes in one file. */
export const SITE_PACK_MAX_BYTES = 50 * 1024 * 1024;
/** What an archive may unpack to: more would fill the memory of the browser that unpacks it. */
export const SITE_UNPACKED_MAX_BYTES = 200 * 1024 * 1024;
export const SITE_MAX_FILES = 3000;
/** The list of files, which the worker reads whole. Plenty for that many files. */
export const SITE_INDEX_MAX_BYTES = 1024 * 1024;

/** Where a file starts in the pack, how long it is there, and whether it is gzipped. */
export type PackedFile = [start: number, length: number, gzipped: 0 | 1];

export type PackIndex = {
  files: Record<string, PackedFile>;
  /** The only page is index.html, so it also answers for the addresses that the site's own script handles. */
  singlePage?: boolean;
};

/**
 * Every type a site may hold, with what it is served as. Nothing else is packed or served: no
 * programs, installers, archives or server code.
 */
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json',
  map: 'application/json',
  webmanifest: 'application/manifest+json',
  xml: 'application/xml',
  txt: 'text/plain; charset=utf-8',
  vtt: 'text/vtt; charset=utf-8',
  wasm: 'application/wasm',
  lottie: 'application/octet-stream',
  riv: 'application/octet-stream',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  bin: 'application/octet-stream',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
};

/** What a file is served as; null for a type a site may not hold. */
export function siteFileType(path: string): string | null {
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  return extension && Object.hasOwn(TYPES, extension) ? TYPES[extension]! : null;
}

export const isPage = (path: string): boolean => /\.html?$/i.test(path);

/** Worth gzipping: text. Pictures, fonts and videos are compressed already. */
export const isText = (path: string): boolean => /^(text\/|application\/(json|manifest|xml|wasm)|image\/(svg|bmp|x-icon)|model\/gltf\+json|font\/[ot]tf)/.test(siteFileType(path) ?? '');

export type Resolved = { path: string; status: 200 | 404 } | { redirect: string } | null;

/** Which file answers for an address, the way static hosts do it: /about is about.html or about/index.html. */
export function resolvePath({ files, singlePage }: PackIndex, pathname: string): Resolved {
  let path: string;
  try {
    // Names from a Mac's archive may spell the same letter in another way than the page does.
    path = decodeURIComponent(pathname).normalize('NFC').replace(/^\/+/, '');
  } catch {
    return null;
  }
  const has = (p: string) => Object.hasOwn(files, p) && siteFileType(p) !== null;
  if (path === '' || path.endsWith('/')) {
    if (has(`${path}index.html`)) return { path: `${path}index.html`, status: 200 };
    const bare = path.replace(/\/+$/, '');
    // Without the slash, so that relative addresses in the page lead where they should.
    if (bare && has(`${bare}.html`)) return { redirect: encodePath(bare) };
  } else {
    if (has(path)) return { path, status: 200 };
    if (has(`${path}.html`)) return { path: `${path}.html`, status: 200 };
    if (has(`${path}/index.html`)) return { redirect: `${encodePath(path)}/` };
  }
  if (singlePage && !/\.[a-z0-9]+$/i.test(path) && has('index.html')) return { path: 'index.html', status: 200 };
  return has('404.html') ? { path: '404.html', status: 404 } : null;
}

/** An address on this site and no other: `//host` cannot come out of it. */
const encodePath = (path: string) => `/${path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/')}`;

/** Reads the index of a pack whose files take up `indexStart` bytes. Null when it is not one: anyone can upload anything. */
export function parseIndex(text: string, indexStart: number): PackIndex | null {
  try {
    const raw = JSON.parse(text) as { files?: unknown; singlePage?: unknown };
    if (!raw.files || typeof raw.files !== 'object' || Array.isArray(raw.files)) return null;
    for (const file of Object.values(raw.files)) {
      if (!Array.isArray(file)) return null;
      const [start, length] = file as unknown[];
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length)) return null;
      if ((start as number) < 0 || (length as number) < 0 || (start as number) + (length as number) > indexStart) return null;
    }
    return { files: raw.files as PackIndex['files'], singlePage: raw.singlePage === true };
  } catch {
    return null;
  }
}

/** What the API tells the worker about the site on a host. */
export type HostedSiteResponse =
  | { state: 'live'; id: string; url: string; size: number; indexStart: number }
  | { state: 'archived' | 'none' };
