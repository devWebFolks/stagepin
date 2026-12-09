import { describe, expect, it } from 'vitest';
import { decryptText, encryptText } from '../../src/crypto';

describe('review link URL encryption', () => {
  it('round-trips and hides the plain text', async () => {
    const url = 'https://acme.webflow.io/?review=abcDEF123_-tokenvalue';
    const enc = await encryptText(url, 'secret-a');
    expect(enc).not.toContain('tokenvalue');
    expect(await decryptText(enc, 'secret-a')).toBe(url);
  });
  it('fails closed with another secret or a tampered value', async () => {
    const enc = await encryptText('x', 'secret-a');
    expect(await decryptText(enc, 'secret-b')).toBeNull();
    expect(await decryptText(`${enc.slice(0, -2)}AA`, 'secret-a')).toBeNull();
    expect(await decryptText(null, 'secret-a')).toBeNull();
  });
});
