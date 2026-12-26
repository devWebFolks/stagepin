import { describe, expect, it } from 'vitest';
import { AllowedHostsSchema, normalizeHost, siteAddress, siteMatchesUrl, sitesIncludeHost, sitesMatchUrl } from '../src/schemas';

describe('staging host input', () => {
  it('reduces pasted host URLs to the hostname', () => {
    for (const input of [
      'https://webfolks.webflow.io/',
      'http://webfolks.webflow.io/?x=1#top',
      'webfolks.webflow.io/',
      ' WebFolks.Webflow.io ',
      'webfolks.webflow.io:443',
      'webfolks.webflow.io.',
      'https://webfolks.webflow.io/index.html',
    ]) {
      expect(normalizeHost(input)).toBe('webfolks.webflow.io');
    }
  });
  it('keeps a path prefix, without trailing slash, query or index.html', () => {
    for (const input of [
      'olexlebid.github.io/amaro-v2/',
      'olexlebid.github.io/amaro-v2',
      'https://olexlebid.github.io/amaro-v2/',
      'https://OlexLebid.github.io/amaro-v2/index.html?review=abc#x',
      'olexlebid.github.io:443/amaro-v2//',
    ]) {
      expect(normalizeHost(input)).toBe('olexlebid.github.io/amaro-v2');
    }
    // Path case is kept: GitHub Pages paths are case-sensitive.
    expect(normalizeHost('user.github.io/Site/Docs/')).toBe('user.github.io/Site/Docs');
  });
  it('the schema accepts hosts and paths and still rejects wildcards and junk', () => {
    expect(AllowedHostsSchema.parse(['https://acme.webflow.io/', 'localhost', 'user.github.io/site/'])).toEqual([
      'acme.webflow.io',
      'localhost',
      'user.github.io/site',
    ]);
    expect(AllowedHostsSchema.safeParse(['*.webflow.io']).success).toBe(false);
    expect(AllowedHostsSchema.safeParse(['not a host']).success).toBe(false);
    expect(AllowedHostsSchema.safeParse(['']).success).toBe(false);
    expect(AllowedHostsSchema.safeParse(['user.github.io/*']).success).toBe(false);
  });
});

describe('staging site matching', () => {
  const site = 'olexlebid.github.io/amaro-v2';
  it('a path prefix covers itself and the pages under it', () => {
    expect(siteMatchesUrl(site, 'https://olexlebid.github.io/amaro-v2')).toBe(true);
    expect(siteMatchesUrl(site, 'https://olexlebid.github.io/amaro-v2/')).toBe(true);
    expect(siteMatchesUrl(site, 'https://olexlebid.github.io/amaro-v2/contact?x=1#y')).toBe(true);
    expect(siteMatchesUrl(site, 'https://olexlebid.github.io/amaro-v2/blog/post')).toBe(true);
  });
  it('a path prefix stops at a segment boundary and at other paths of the host', () => {
    expect(siteMatchesUrl(site, 'https://olexlebid.github.io/amaro-v1/')).toBe(false);
    expect(siteMatchesUrl(site, 'https://olexlebid.github.io/amaro-v2-old/')).toBe(false);
    expect(siteMatchesUrl(site, 'https://olexlebid.github.io/')).toBe(false);
    expect(siteMatchesUrl(site, 'https://other.github.io/amaro-v2/')).toBe(false);
  });
  it('only web pages match, whatever host another scheme carries', () => {
    expect(siteMatchesUrl('acme.webflow.io', 'javascript://acme.webflow.io/%0aalert(1)//')).toBe(false);
    expect(siteMatchesUrl('acme.webflow.io', 'ftp://acme.webflow.io/')).toBe(false);
    expect(siteMatchesUrl('acme.webflow.io', 'http://acme.webflow.io:3000/')).toBe(true);
  });
  it('a bare host covers every path, exact host only', () => {
    expect(siteMatchesUrl('acme.webflow.io', 'https://acme.webflow.io/about')).toBe(true);
    expect(siteMatchesUrl('acme.webflow.io', 'https://www.acme.webflow.io/')).toBe(false);
    expect(siteMatchesUrl('acme.webflow.io', 'not a url')).toBe(false);
  });
  it('opens a folder with a slash at the end, and a page of its own without one', () => {
    expect(siteAddress('acme.webflow.io')).toBe('https://acme.webflow.io/');
    expect(siteAddress(site)).toBe('https://olexlebid.github.io/amaro-v2/');
    expect(siteAddress('user.github.io/app/v2.0')).toBe('https://user.github.io/app/v2.0/');
    expect(siteAddress('user.github.io/app/v2.html')).toBe('https://user.github.io/app/v2.html');
    expect(siteAddress('localhost/old.PHP', { localhost: 'http://localhost:8080' })).toBe('http://localhost:8080/old.PHP');
  });
  it('lists: any site matches, and the host check ignores paths', () => {
    const sites = ['acme.webflow.io', site];
    expect(sitesMatchUrl(sites, 'https://olexlebid.github.io/amaro-v2/contact')).toBe(true);
    expect(sitesMatchUrl(sites, 'https://olexlebid.github.io/amaro-v1/')).toBe(false);
    expect(sitesIncludeHost(sites, 'olexlebid.github.io')).toBe(true);
    expect(sitesIncludeHost(sites, 'github.io')).toBe(false);
  });
});
