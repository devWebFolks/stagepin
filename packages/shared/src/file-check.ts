import { extensionOf } from '@stagepin/shared/attachments';

// Looks inside a file before it is taken: it must be what its name says and hold nothing that runs
// on the computer of whoever opens it. The widget asks first, to tell right away; the API decides.
// This is not a virus scanner: a document made to break a certain program still gets through.

/** What a double click may run, on its own or out of an archive. */
const RUNS = new Set(
  (
    'exe com scr pif bat cmd ps1 psm1 vbs vbe js jse wsf wsh hta msi msp msix appx lnk url scf reg cpl dll sys inf ' +
    'jar jnlp apk ipa app pkg dmg iso img vhd vhdx chm gadget application xll xla iqy slk one command sh workflow scpt ' +
    'desktop deb rpm run docm dotm xlsm xlsb xltm xlam pptm potm ppam ppsm'
  ).split(' '),
);
const ARCHIVES = new Set('zip rar 7z ace arj cab gz bz2 xz tar tgz lzh'.split(' '));

/** How a file of each kind starts: the offset, then the bytes as Latin-1 text. */
const PK: [number, string] = [0, 'PK\x03\x04'];
const OLE: [number, string] = [0, '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'];
const RTF: [number, string] = [0, '{\\rtf'];
const RIFF: [number, string] = [0, 'RIFF'];
const EBML: [number, string] = [0, '\x1a\x45\xdf\xa3'];
const MP4: [number, string] = [4, 'ftyp'];
const FONT: [number, string][] = [[0, '\0\x01\0\0'], [0, 'OTTO'], [0, 'true'], [0, 'ttcf']];
const TIFF: [number, string][] = [[0, 'II*\0'], [0, 'MM\0*']];
const STARTS: Record<string, [number, string][]> = {
  pdf: [[0, '%PDF-'], [3, '%PDF-']],
  gif: [[0, 'GIF8']],
  mp4: [MP4],
  m4v: [MP4],
  m4a: [MP4],
  mov: [MP4, [4, 'moov'], [4, 'mdat'], [4, 'wide'], [4, 'free'], [4, 'skip']],
  webm: [EBML],
  mkv: [EBML],
  avi: [RIFF],
  wav: [RIFF, [0, 'RF64']],
  mp3: [[0, 'ID3'], [0, '\xff\xfb'], [0, '\xff\xfa'], [0, '\xff\xf3'], [0, '\xff\xf2'], [0, '\xff\xe3'], [0, '\xff\xe2']],
  zip: [PK],
  docx: [PK],
  xlsx: [PK],
  pptx: [PK],
  odt: [PK],
  ods: [PK],
  odp: [PK],
  pages: [PK],
  numbers: [PK],
  key: [PK],
  sketch: [PK],
  xd: [PK],
  fig: [PK, [0, 'fig-']],
  rar: [[0, 'Rar!\x1a\x07']],
  doc: [OLE, RTF],
  xls: [OLE],
  ppt: [OLE],
  rtf: [RTF],
  psd: [[0, '8BPS']],
  ai: [[0, '%PDF-'], [0, '%!PS']],
  eps: [[0, '%!PS'], [0, '\xc5\xd0\xd3\xc6']],
  tif: TIFF,
  tiff: TIFF,
  bmp: [[0, 'BM']],
  ttf: FONT,
  otf: FONT,
  woff: [[0, 'wOFF']],
  woff2: [[0, 'wOF2']],
};
const TEXTS = new Set('txt md csv tsv json xml svg'.split(' '));

/** The stream an old Office file keeps its text in. An installer has the same container without it. */
const OLE_STREAMS: Record<string, string[]> = { doc: ['WordDocument'], xls: ['Workbook', 'Book'], ppt: ['PowerPoint Document'] };

const LOCKED = "has a password, so it can't be checked";
const DAMAGED = "is damaged or can't be checked";
const MACROS = "has macros inside, which can't be added";

type Entry = { name: string; locked: boolean };

/** Bytes as text with one character for each, so that text and binary parts can be searched alike. */
function latin1(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  return parts.join('');
}

const utf16 = (text: string) => [...text].map((c) => `${c}\0`).join('');

/** What is in a ZIP, from the directory at its end. Null when that cannot be read. */
function zipEntries(bytes: Uint8Array): Entry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lowest = Math.max(0, bytes.length - 22 - 0xffff);
  let end = bytes.length - 22;
  while (end >= lowest && !(view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === bytes.length)) end--;
  if (end < lowest) return null;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) return null;
    const nameEnd = at + 46 + view.getUint16(at + 28, true);
    entries.push({ name: new TextDecoder().decode(bytes.subarray(at + 46, nameEnd)), locked: (view.getUint16(at + 8, true) & 1) === 1 });
    at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** What is in a RAR 4. A password can hide the names too: that is one locked entry. */
function rar4Entries(bytes: Uint8Array): Entry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: Entry[] = [];
  let at = 7;
  while (at + 7 <= bytes.length) {
    const type = bytes[at + 2]!;
    const flags = view.getUint16(at + 3, true);
    const size = view.getUint16(at + 5, true);
    if (size < 7 || at + size > bytes.length) return null;
    if (type === 0x7b) break;
    if (type === 0x73 && flags & 0x80) return [{ name: '', locked: true }];
    if (type === 0x74) {
      if (size < 32) return null;
      const from = at + 32 + (flags & 0x100 ? 8 : 0);
      const name = latin1(bytes.subarray(from, from + view.getUint16(at + 26, true)));
      // The name for old programs comes first, then the same one packed in Unicode.
      entries.push({ name: name.split('\0')[0]!, locked: (flags & 4) !== 0 });
    }
    at += size + (flags & 0x8000 || type === 0x74 ? view.getUint32(at + 7, true) : 0);
  }
  return entries;
}

/** What is in a RAR 5. */
function rar5Entries(bytes: Uint8Array): Entry[] | null {
  const entries: Entry[] = [];
  let at = 8;
  // A number of 7 bits in each byte, the lowest first.
  const number = () => {
    let value = 0;
    for (let factor = 1; ; factor *= 128) {
      const byte = bytes[at++];
      if (byte === undefined || factor > 2 ** 49) throw new RangeError('Not a number');
      value += (byte & 127) * factor;
      if (byte < 128) return value;
    }
  };
  while (at + 7 <= bytes.length) {
    at += 4;
    const size = number();
    const end = at + size;
    if (size === 0 || end > bytes.length) return null;
    const type = number();
    const flags = number();
    const extra = flags & 1 ? number() : 0;
    const data = flags & 2 ? number() : 0;
    if (type === 4) return [{ name: '', locked: true }];
    if (type === 5) break;
    if (type === 2) {
      const has = number();
      number(); // size
      number(); // attributes
      at += (has & 2 ? 4 : 0) + (has & 4 ? 4 : 0);
      number(); // compression
      number(); // system
      const length = number();
      const name = new TextDecoder().decode(bytes.subarray(at, at + length));
      let locked = false;
      at = end - extra;
      while (at < end) {
        const next = number() + at;
        if (number() === 1) locked = true;
        at = next;
      }
      entries.push({ name, locked });
    }
    at = end + data;
  }
  return entries;
}

/** Windows drops dots and spaces at the end of a name. */
const kindOfName = (name: string) => extensionOf(name.replace(/[. ]+$/, ''));

function archiveProblem(entries: Entry[] | null, extension: string): string | null {
  // No system takes a name this long, and the patterns below would take long on it.
  if (!entries || entries.length === 0 || entries.some((e) => e.name.length > 4096)) return DAMAGED;
  if (entries.some((e) => e.locked)) return LOCKED;
  const names = entries.map((e) => e.name.replaceAll('\\', '/'));
  if (names.some((n) => /(^|\/)(vbaProject\.bin|activeX\d*\.(bin|xml))$/i.test(n) || /^(Basic|Scripts)\/./.test(n) && /^od/.test(extension))) return MACROS;
  if (/^(docx|xlsx|pptx)$/.test(extension) && !names.includes('[Content_Types].xml')) return wrongKind(extension);
  for (const name of names) {
    const parts = name.split('/');
    const last = parts.pop()!;
    // A Mac program is a folder.
    const found = RUNS.has(kindOfName(last)) ? last : parts.find((p) => kindOfName(p) === 'app');
    if (found) return `has ${found} inside, which can't be added`;
    if ((extension === 'zip' || extension === 'rar') && ARCHIVES.has(kindOfName(last))) return `has an archive inside, ${last}. Add that one on its own`;
  }
  return null;
}

const wrongKind = (extension: string) => `is not a real ${extension.toUpperCase()} file`;

/**
 * Why a file of an accepted type cannot be added, to be read after its name, or null when it can.
 * `extension` is one `isFileType` knows.
 */
export function fileProblem(bytes: Uint8Array, extension: string): string | null {
  const head = latin1(bytes.subarray(0, 16));
  if (TEXTS.has(extension)) {
    const wide = head.startsWith('\xff\xfe') || head.startsWith('\xfe\xff');
    if (!wide && bytes.includes(0)) return wrongKind(extension);
    if (extension !== 'svg' && extension !== 'xml') return null;
    const text = new TextDecoder(head.startsWith('\xff\xfe') ? 'utf-16le' : wide ? 'utf-16be' : 'utf-8').decode(bytes);
    const scripted = /<([\w-]+:)?script[\s/>]|javascript:/i.test(text) || (extension === 'svg' && /\son[a-z]+\s*=\s*["']/i.test(text));
    return scripted ? "has a script inside, which can't be added" : null;
  }
  if (!STARTS[extension]?.some(([at, start]) => head.startsWith(start, at))) return wrongKind(extension);

  if (head.startsWith(PK[1])) return archiveProblem(zipEntries(bytes), extension);
  if (extension === 'rar') {
    try {
      return archiveProblem(bytes[6] === 1 ? rar5Entries(bytes) : rar4Entries(bytes), extension);
    } catch {
      return DAMAGED;
    }
  }
  if (head.startsWith(OLE[1])) {
    const text = latin1(bytes);
    if (!OLE_STREAMS[extension]?.some((stream) => text.includes(utf16(stream)))) return wrongKind(extension);
    return text.includes(utf16('_VBA_PROJECT')) ? MACROS : null;
  }
  if (head.startsWith(RTF[1])) return /\\objdata/i.test(latin1(bytes)) ? "has another file inside, which can't be added" : null;
  // Starts a program from the document. Names in a PDF may have any letter written as #4C.
  if (head.includes('%PDF-') && /\/Launch\b/.test(latin1(bytes).replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))))) {
    return "starts a program when opened, so it can't be added";
  }
  return null;
}
