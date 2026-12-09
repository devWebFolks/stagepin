import { describe, expect, it } from 'vitest';
import { AllowedHostsSchema, normalizeHost } from '../src/schemas';

describe('staging host input', () => {
  it('reduces pasted URLs to the hostname', () => {
    for (const input of [
      'https://webfolks.webflow.io/',
      'http://webfolks.webflow.io/about?x=1#top',
      'webfolks.webflow.io/',
      ' WebFolks.Webflow.io ',
      'webfolks.webflow.io:443',
      'webfolks.webflow.io.',
    ]) {
      expect(normalizeHost(input)).toBe('webfolks.webflow.io');
    }
  });
  it('the schema accepts URLs and still rejects wildcards and junk', () => {
    expect(AllowedHostsSchema.parse(['https://acme.webflow.io/', 'localhost'])).toEqual(['acme.webflow.io', 'localhost']);
    expect(AllowedHostsSchema.safeParse(['*.webflow.io']).success).toBe(false);
    expect(AllowedHostsSchema.safeParse(['not a host']).success).toBe(false);
    expect(AllowedHostsSchema.safeParse(['']).success).toBe(false);
  });
});
