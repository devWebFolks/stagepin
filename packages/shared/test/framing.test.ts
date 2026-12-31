import { expect, it } from 'vitest';
import { frameBlock } from '../src/framing';

const block = (headers: Record<string, string>) => frameBlock(new Headers(headers), 'site.com');

it('names X-Frame-Options only when it forbids every frame', () => {
  expect(block({ 'X-Frame-Options': 'deny' })).toEqual({ header: 'X-Frame-Options', from: 'DENY', to: 'SAMEORIGIN' });
  expect(block({ 'X-Frame-Options': 'SAMEORIGIN' })).toBeNull();
  expect(block({})).toBeNull();
});

it('names the frame-ancestors that leaves the site out, and keeps the sites it allows', () => {
  const csp = (value: string) => block({ 'Content-Security-Policy': value });
  expect(csp("default-src 'self'; frame-ancestors 'none'; img-src *")).toEqual({
    header: 'Content-Security-Policy',
    from: "frame-ancestors 'none'",
    to: "frame-ancestors 'self'",
  });
  expect(csp('frame-ancestors https://a.com https://b.com')?.to).toBe("frame-ancestors 'self' https://a.com https://b.com");
  expect(csp("frame-ancestors 'self', frame-ancestors 'none'")?.from).toBe("frame-ancestors 'none'");
  expect(csp('frame-ancestors https://site.com')).toBeNull();
  expect(csp("default-src 'none'")).toBeNull();
});

it('goes by the policy when both headers are there, as browsers do', () => {
  expect(block({ 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'DENY' })).toBeNull();
  expect(block({ 'Content-Security-Policy': "frame-ancestors 'none'", 'X-Frame-Options': 'DENY' })?.header).toBe('Content-Security-Policy');
});
