import { describe, expect, it } from 'vitest';
import { breakpointFor, parseUserAgent, viewportLabel } from '../src/context';

const UA = {
  chromeMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  edgeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  chromeAndroidTablet:
    'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIpad:
    'Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  firefoxIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
};

describe('parseUserAgent', () => {
  it.each([
    ['chromeMac', 'Chrome', '131.0.0.0', 'macOS', '10.15', 'desktop'],
    ['safariMac', 'Safari', '18.2', 'macOS', '10.15', 'desktop'],
    ['firefoxWin', 'Firefox', '133.0', 'Windows', '10/11', 'desktop'],
    ['edgeWin', 'Edge', '131.0.2903.70', 'Windows', '10/11', 'desktop'],
    ['safariIphone', 'Safari', '18.2', 'iOS', '18.2', 'mobile'],
    ['chromeIphone', 'Chrome', '131.0.6778.73', 'iOS', '18.2', 'mobile'],
    ['firefoxIphone', 'Firefox', '133.0', 'iOS', '18.2', 'mobile'],
    ['chromeAndroid', 'Chrome', '131.0.0.0', 'Android', '14', 'mobile'],
    ['chromeAndroidTablet', 'Chrome', '131.0.0.0', 'Android', '14', 'tablet'],
    ['safariIpad', 'Safari', '17.6', 'iOS', '17.6', 'tablet'],
  ] as const)('%s', (key, browser, version, os, osVersion, device) => {
    const parsed = parseUserAgent(UA[key]);
    expect(parsed.browser).toEqual({ name: browser, version });
    expect(parsed.os).toEqual({ name: os, version: osVersion });
    expect(parsed.deviceType).toBe(device);
  });

  it('returns only a device type for unknown agents', () => {
    expect(parseUserAgent('curl/8.0')).toEqual({ deviceType: 'desktop' });
  });
});

describe('breakpointFor', () => {
  it('uses the 992, 768 and 480 px thresholds', () => {
    expect(breakpointFor(1280)).toBe('desktop');
    expect(breakpointFor(992)).toBe('desktop');
    expect(breakpointFor(991)).toBe('tablet');
    expect(breakpointFor(768)).toBe('tablet');
    expect(breakpointFor(767)).toBe('mobile-landscape');
    expect(breakpointFor(480)).toBe('mobile-landscape');
    expect(breakpointFor(390)).toBe('mobile-portrait');
  });
});

describe('viewportLabel', () => {
  it('formats width × height', () => {
    expect(viewportLabel({ viewport: { w: 390, h: 844 } })).toBe('390 × 844');
  });
});
