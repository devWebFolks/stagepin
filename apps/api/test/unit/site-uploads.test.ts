import { describe, expect, it } from 'vitest';
import { mayUpload } from '../../src/site-uploads';

const SITES_URL = 'https://*-preview.example.com';

describe('who may upload a site', () => {
  it('is only the people on the list, and nobody without one', () => {
    const env = { SITES_URL, SITES_USERS: 'Ann@example.com, bo@example.com' };
    expect(mayUpload(env, 'ann@example.com')).toBe(true);
    expect(mayUpload(env, 'BO@example.com')).toBe(true);
    for (const email of ['eve@example.com', 'n@example.com', 'ann@example.com.evil.com', '', '*']) expect(mayUpload(env, email), email).toBe(false);
    for (const SITES_USERS of [undefined, '', ' , ']) expect(mayUpload({ SITES_URL, SITES_USERS }, 'ann@example.com')).toBe(false);
  });

  it('is everyone with a star, once there is a place for the sites', () => {
    expect(mayUpload({ SITES_URL, SITES_USERS: '*' }, 'eve@example.com')).toBe(true);
    expect(mayUpload({ SITES_USERS: '*' }, 'eve@example.com')).toBe(false);
  });
});
