import { expect, it } from 'vitest';
import { pageLabel } from '../src/page';

it('names the front page and leaves other paths as they are', () => {
  expect(['/', '/about-us', '/home'].map(pageLabel)).toEqual(['home', '/about-us', '/home']);
});
