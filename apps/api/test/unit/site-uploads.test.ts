import { expect, it } from 'vitest';
import { mayUpload } from '../../src/site-uploads';

const SITES_URL = 'https://*.preview.example.com';

it('lets only Unlimited upload a site, once there is a place for the sites', () => {
  expect(mayUpload({ SITES_URL }, 'unlimited')).toBe(true);
  expect(mayUpload({ SITES_URL }, 'free')).toBe(false);
  expect(mayUpload({}, 'unlimited')).toBe(false);
});
