import { describe, expect, it } from 'vitest';
import { isText, parseIndex, resolvePath, siteFileType, type PackIndex } from '../src/site-pack';

const index = (names: string[], singlePage = false): PackIndex => ({ files: Object.fromEntries(names.map((n) => [n, [0, 1, 0]])), singlePage });

describe('siteFileType', () => {
  it('knows what a site is made of, whatever the case', () => {
    expect(siteFileType('a/INDEX.HTML')).toBe('text/html; charset=utf-8');
    expect(siteFileType('hero.jpg')).toBe('image/jpeg');
    expect(isText('icon.svg')).toBe(true);
    expect(isText('film.mp4')).toBe(false);
  });

  it('has no type for programs, archives, server code and hidden files', () => {
    for (const name of ['setup.exe', 'app.dmg', 'app.apk', 'run.sh', 'run.bat', 'x.ps1', 'x.jar', 'index.php', 'x.py', 'x.asp', 'x.zip', 'x.html.exe', '.env', '.htaccess', 'LICENSE', 'x.constructor', 'x.__proto__'])
      expect(siteFileType(name), name).toBeNull();
  });
});

describe('resolvePath', () => {
  const site = index(['index.html', 'about.html', 'blog/index.html', 'css/a b.css', 'й.png', '404.html']);

  it('finds pages with and without their endings', () => {
    expect(resolvePath(site, '/')).toEqual({ path: 'index.html', status: 200 });
    expect(resolvePath(site, '/about')).toEqual({ path: 'about.html', status: 200 });
    expect(resolvePath(site, '/about.html')).toEqual({ path: 'about.html', status: 200 });
    expect(resolvePath(site, '/about/')).toEqual({ redirect: '/about' });
    expect(resolvePath(site, '/blog')).toEqual({ redirect: '/blog/' });
    expect(resolvePath(site, '/blog/')).toEqual({ path: 'blog/index.html', status: 200 });
  });

  it('reads names with spaces and letters spelled in two ways', () => {
    expect(resolvePath(site, '/css/a%20b.css')).toEqual({ path: 'css/a b.css', status: 200 });
    expect(resolvePath(site, `/${encodeURIComponent('й'.normalize('NFD'))}.png`)).toEqual({ path: 'й.png', status: 200 });
  });

  it('answers with the 404 page of the site, or with none', () => {
    expect(resolvePath(site, '/nothing')).toEqual({ path: '404.html', status: 404 });
    expect(resolvePath(index(['index.html']), '/nothing')).toBeNull();
    expect(resolvePath(site, '/%E0%A4%A')).toBeNull();
  });

  it('gives a one-page app its page, but not in place of a missing file', () => {
    const app = index(['index.html'], true);
    expect(resolvePath(app, '/orders/12')).toEqual({ path: 'index.html', status: 200 });
    expect(resolvePath(app, '/logo.png')).toBeNull();
  });

  it('does not serve a type a site may not hold, though the pack has it', () => {
    expect(resolvePath(index(['index.html', 'setup.exe', 'shell.php']), '/setup.exe')).toBeNull();
    expect(resolvePath(index(['index.html', 'shell.php']), '/shell.php')).toBeNull();
  });

  it('never redirects to another host, and is not fooled by built-in names', () => {
    expect(resolvePath(index(['/evil.com.html', 'evil.com.html']), '//evil.com/')).toEqual({ redirect: '/evil.com' });
    expect(resolvePath(index(['\\evil.com/index.html']), '/%5Cevil.com')).toEqual({ redirect: '/%5Cevil.com/' });
    for (const name of ['/__proto__', '/constructor', '/toString/']) expect(resolvePath(index(['index.html']), name)).toBeNull();
  });
});

describe('parseIndex', () => {
  it('reads an index', () => {
    expect(parseIndex('{"files":{"index.html":[0,10,1]}}', 10)).toEqual({ files: { 'index.html': [0, 10, 1] }, singlePage: false });
  });

  it('refuses what is broken or points outside the files', () => {
    for (const text of ['', 'null', '[]', '{}', '{"files":[]}', '{"files":{"a.js":"x"}}', '{"files":{"a.js":[-1,5,0]}}', '{"files":{"a.js":[5,6,0]}}', '{"files":{"a.js":[0,1.5,0]}}', '{"files":{"a.js":["0",1,0]}}'])
      expect(parseIndex(text, 10), text).toBeNull();
  });
});
