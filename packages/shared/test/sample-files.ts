import { extensionOf } from '../src/attachments';

// Small files with the right insides for their type, for tests here, in the API and end to end.

const text = new TextEncoder();
const join = (...parts: (Uint8Array | number[])[]) => {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};
const le = (value: number, size: number) => Array.from({ length: size }, (_, i) => Math.floor(value / 256 ** i) % 256);

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});
const crc = (bytes: Uint8Array) => (bytes.reduce((c, b) => (c >>> 8) ^ CRC[(c ^ b) & 255]!, ~0) ^ ~0) >>> 0;

type Inside = Record<string, string>;

/** A ZIP with these files, not packed. `flags` 1 marks them as locked with a password. */
export function zip(files: Inside, flags = 0): Uint8Array {
  const local: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const [n, data] = [text.encode(name), text.encode(content)];
    const common = [...le(20, 2), ...le(flags | 0x800, 2), ...le(0, 2), ...le(0, 4), ...le(crc(data), 4), ...le(data.length, 4), ...le(data.length, 4), ...le(n.length, 2), ...le(0, 2)];
    const entry = join(le(0x04034b50, 4), common, n, data);
    directory.push(join(le(0x02014b50, 4), le(20, 2), common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(at, 4), n));
    local.push(entry);
    at += entry.length;
  }
  const listed = join(...directory);
  const count = le(directory.length, 2);
  return join(...local, listed, le(0x06054b50, 4), le(0, 4), count, count, le(listed.length, 4), le(at, 4), le(0, 2));
}

/** A RAR 4 with these files, not packed. */
export function rar4(files: Inside, flags = 0): Uint8Array {
  const block = (type: number, blockFlags: number, body: number[]) => {
    const head = Uint8Array.from([type, ...le(blockFlags, 2), ...le(body.length + 7, 2), ...body]);
    return [...le(crc(head) & 0xffff, 2), ...head];
  };
  const parts = Object.entries(files).map(([name, content]) => {
    const [n, data] = [text.encode(name), text.encode(content)];
    const size = le(data.length, 4);
    return [...block(0x74, 0x8000 | flags, [...size, ...size, 3, ...le(crc(data), 4), ...le(0x21, 4), 29, 0x30, ...le(n.length, 2), ...le(0o100644, 4), ...n]), ...data];
  });
  return join(text.encode('Rar!'), [0x1a, 7, 0], block(0x73, 0, le(0, 6)), ...parts, block(0x7b, 0x4000, []));
}

/** A RAR 5 with these files, not packed. */
export function rar5(files: Inside, locked = false): Uint8Array {
  const n = (value: number): number[] => (value < 128 ? [value] : [(value % 128) | 128, ...n(Math.floor(value / 128))]);
  const block = (body: number[]) => {
    const head = Uint8Array.from([...n(body.length), ...body]);
    return [...le(crc(head), 4), ...head];
  };
  const extra = locked ? [3, 1, 0, 0] : [];
  const parts = Object.entries(files).map(([name, content]) => {
    const [title, data] = [text.encode(name), text.encode(content)];
    const flags = locked ? 3 : 2;
    return [...block([2, flags, ...(locked ? n(extra.length) : []), ...n(data.length), 4, ...n(data.length), ...n(0o100644), ...le(crc(data), 4), 0, 1, ...n(title.length), ...title, ...extra]), ...data];
  });
  return join(text.encode('Rar!'), [0x1a, 7, 1, 0], block([1, 0, 0]), ...parts, block([5, 0, 0]));
}

/** An old Office file as far as the check looks: the container and the names of its streams. */
export const ole = (...streams: string[]) => join([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], new Uint8Array(504), ...streams.map((s) => [...s].flatMap((c) => [c.charCodeAt(0), 0])));

const pad = (start: string, size: number) => {
  const bytes = new Uint8Array(Math.max(size, start.length)).fill(97);
  bytes.set([...start].map((c) => c.charCodeAt(0)));
  return bytes;
};

/** A file that is what its name says, of about `size` bytes. */
export function sampleFile(name: string, size = 0): Uint8Array {
  const extension = extensionOf(name);
  if (/^(docx|xlsx|pptx)$/.test(extension)) return zip({ '[Content_Types].xml': '<Types/>', 'content.xml': 'a'.repeat(size) });
  if (extension === 'zip') return zip({ 'photos/one.jpg': 'a'.repeat(size) });
  if (extension === 'rar') return rar5({ 'photos/one.jpg': 'a'.repeat(size) });
  const starts: Record<string, string> = { pdf: '%PDF-1.7\n', mov: '\0\0\0\x14ftypqt  ', mp4: '\0\0\0\x18ftypisom', svg: '<svg/>' };
  return pad(Object.hasOwn(starts, extension) ? starts[extension]! : '', Math.max(size, 7));
}
