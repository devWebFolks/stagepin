import { gunzipSync, strFromU8, strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseIndex, SITE_MAX_FILES } from '@stagepin/shared/site-pack';
import { addWidget, packSite, readArchive } from '../src/lib/site-archive';

const KEY = 'proj_abcdefghij123456';
const zip = (files: Record<string, string | Uint8Array>, name = 'site.zip') =>
  new File([zipSync(Object.fromEntries(Object.entries(files).map(([n, b]) => [n, typeof b === 'string' ? strToU8(b) : b]))) as Uint8Array<ArrayBuffer>], name);
const names = async (files: Record<string, string>) => [...(await readArchive(zip(files))).files.keys()].sort();

describe('readArchive', () => {
  it('finds the site inside the folders it was zipped with', async () => {
    expect(await names({ 'index.html': 'x', 'css/a.css': 'x' })).toEqual(['css/a.css', 'index.html']);
    expect(await names({ 'my site/index.html': 'x', 'my site/a.js': 'x' })).toEqual(['a.js', 'index.html']);
    const source = '<script type="module" src="/src/main.tsx"></script>';
    expect(await names({ 'app/index.html': source, 'app/dist/index.html': 'x', 'app/dist/a.js': 'x' })).toEqual(['a.js', 'index.html']);
    expect(await names({ 'landing.html': 'x' })).toEqual(['index.html', 'landing.html']);
  });

  it('leaves out programs, server code and archives, and names them', async () => {
    const { files, skipped } = await readArchive(zip({ 'index.html': 'x', 'setup.exe': 'MZ', 'shell.php': '<?php', 'run.sh': '#!', 'more.zip': 'PK', 'photo.jpg.exe': 'MZ' }));
    expect([...files.keys()]).toEqual(['index.html']);
    expect(skipped.sort()).toEqual(['more.zip', 'photo.jpg.exe', 'run.sh', 'setup.exe', 'shell.php']);
  });

  it('leaves out hidden files, which hold secrets, and what a Mac adds', async () => {
    expect(await names({ 'index.html': 'x', '.env': 'KEY=1', '.git/config.json': '{}', 'a/.secret.json': '{}', '__MACOSX/index.html': 'x', 'node_modules/a/index.js': 'x', '.well-known/a.json': '{}' })).toEqual([
      '.well-known/a.json',
      'index.html',
    ]);
  });

  it('drops names that point out of the site', async () => {
    expect(await names({ 'index.html': 'x', '../../evil.js': 'x', 'a/../../evil.js': 'x', '..\\evil.js': 'x', '/abs.js': 'x', 'win\\b.js': 'x' })).toEqual(['abs.js', 'index.html', 'win/b.js']);
  });

  it('refuses an archive that unpacks to too much before unpacking it', async () => {
    const noise = Uint8Array.from({ length: 256 * 1024 }, () => Math.random() * 256);
    const bomb = zipSync({ 'index.html': strToU8('x'), 'a.js': noise });
    // Says of itself, in the list of files at its end, that a.js is 250 MB.
    const view = new DataView(bomb.buffer, bomb.byteOffset);
    let at = bomb.length - 22;
    while (view.getUint32(at, true) !== 0x02014b50) at -= 1; // the last entry, a.js
    view.setUint32(at + 24, 250 * 1024 * 1024, true);
    await expect(readArchive(new File([bomb as Uint8Array<ArrayBuffer>], 'bomb.zip'))).rejects.toThrow(/too large/);
  });

  it('refuses too many files', async () => {
    const many = Object.fromEntries(Array.from({ length: SITE_MAX_FILES + 1 }, (_, i) => [`${i}.html`, '']));
    await expect(readArchive(zip(many))).rejects.toThrow(/too many files/);
  });

  it('says what is wrong in words that help', async () => {
    await expect(readArchive(new File(['x'], 'site.rar'))).rejects.toThrow('Choose a .zip file');
    await expect(readArchive(new File(['not a zip'], 'site.zip'))).rejects.toThrow(/did not open/);
    await expect(readArchive(zip({ 'a.css': 'x' }))).rejects.toThrow(/no pages/);
    await expect(readArchive(zip({ 'a.html': 'x', 'b.html': 'x' }))).rejects.toThrow(/no index.html/);
    await expect(readArchive(zip({ 'index.html': '<script src="/src/main.ts">' }))).rejects.toThrow(/source code/);
  });
});

describe('addWidget', () => {
  const add = (html: string) => strFromU8(addWidget(strToU8(html), KEY));
  const count = (html: string) => html.split('data-project=').length - 1;

  it('puts the widget first in the head', () => {
    expect(add('<!doctype html><html><head lang="uk"><title>Привіт</title>')).toMatch(new RegExp(`<head lang="uk"><script defer src="[^"]+" data-project="${KEY}"></script><title>Привіт`));
    expect(add('<header>Hi</header>')).toMatch(/^<script defer/);
  });

  it('replaces a snippet the page came with', () => {
    const page = add('<head><script defer src="https://x.com/review.js" data-project="proj_0000000000000000"></script></head>');
    expect(count(page)).toBe(1);
    expect(page).toContain(KEY);
  });

  it('keeps every other byte of a page in an old encoding', () => {
    const bytes = Uint8Array.from([...strToU8('<head>'), 0xcf, 0xf0, 0x98, 0xff]);
    expect([...addWidget(bytes, KEY).slice(-4)]).toEqual([0xcf, 0xf0, 0x98, 0xff]);
  });
});

describe('packSite', () => {
  it('makes a pack that the worker can read', async () => {
    const picture = Uint8Array.from({ length: 300 }, (_, i) => i % 256);
    const site = await readArchive(zip({ 'index.html': `<head></head>${'text '.repeat(200)}`, 'a.png': picture }));
    const { pack, indexStart } = await packSite(site, KEY);
    const bytes = new Uint8Array(await pack.arrayBuffer());
    const index = parseIndex(strFromU8(bytes.subarray(indexStart)), indexStart)!;
    expect(index.singlePage).toBe(true);
    const [start, length, gzipped] = index.files['index.html']!;
    expect(gzipped).toBe(1);
    expect(strFromU8(gunzipSync(bytes.slice(start, start + length)))).toContain(KEY);
    const [from, size, plain] = index.files['a.png']!;
    expect(plain).toBe(0);
    expect(bytes.slice(from, from + size)).toEqual(picture);
  });
});
