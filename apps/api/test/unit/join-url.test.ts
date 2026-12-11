import { describe, expect, it } from 'vitest';
import { joinUrl } from '../../src/http';

describe('joinUrl', () => {
  it('keeps the base path (Supabase function URL)', () => {
    expect(joinUrl('https://ref.supabase.co/functions/v1/api', '/v1/auth/verify')).toBe(
      'https://ref.supabase.co/functions/v1/api/v1/auth/verify',
    );
  });
  it('handles trailing and leading slashes', () => {
    expect(joinUrl('http://localhost:8787/', '/v1/x')).toBe('http://localhost:8787/v1/x');
    expect(joinUrl('https://u.github.io/stagepin/', 'auth/callback')).toBe('https://u.github.io/stagepin/auth/callback');
  });
});
