import { expect, it } from 'vitest';
import { inRegion } from '../src/region';

it('pins a call to a region, and leaves the address alone without one', () => {
  expect(inRegion('https://api/v1/projects', 'eu-west-1')).toBe('https://api/v1/projects?forceFunctionRegion=eu-west-1');
  expect(inRegion('https://api/v1/comments?path=%2F', 'eu-west-1')).toBe('https://api/v1/comments?path=%2F&forceFunctionRegion=eu-west-1');
  expect(inRegion('https://api/v1/projects', '')).toBe('https://api/v1/projects');
  expect(inRegion('https://api/v1/projects', 'auto')).toBe('https://api/v1/projects');
  expect(inRegion('https://api/v1/projects', undefined)).toBe('https://api/v1/projects');
});
