import { describe, expect, it } from 'vitest';
import { applyClientHints, breakpointFor, browserLabel, contextBadge, deviceLabel, osLabel, parseUserAgent, screenKind, viewportLabel } from '../src/context';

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

describe('screenKind', () => {
  it('goes by the device, and on a computer by the width of the page', () => {
    expect(screenKind('mobile', 844)).toBe('mobile');
    expect(screenKind('tablet', 1180)).toBe('tablet');
    expect(screenKind('desktop', 1440)).toBe('desktop');
    expect(screenKind('desktop', 820)).toBe('tablet');
    expect(screenKind('desktop', 600)).toBe('mobile');
    expect(screenKind('desktop', 375)).toBe('mobile');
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

describe('device model', () => {
  it.each([
    ['chromeMac', 'Mac'],
    ['firefoxWin', undefined],
    ['safariIphone', 'iPhone'],
    ['safariIpad', 'iPad'],
    ['chromeAndroid', 'Pixel 8'],
    ['chromeAndroidTablet', 'SM-X710'],
  ] as const)('%s', (key, model) => {
    expect(parseUserAgent(UA[key]).deviceModel).toBe(model);
  });

  it('ignores the "K" placeholder of reduced Android User-Agents', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    expect(parseUserAgent(ua).deviceModel).toBeUndefined();
  });

  it('reads the model from an older Build/ style User-Agent', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 12; SM-G991B Build/SP1A.210812.016) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.127 Mobile Safari/537.36';
    expect(parseUserAgent(ua).deviceModel).toBe('SM-G991B');
  });
});

describe('applyClientHints', () => {
  it('replaces the frozen values with the real browser version, OS version and model', () => {
    const reduced = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    const out = applyClientHints(parseUserAgent(reduced), {
      platform: 'Android',
      platformVersion: '15.0.0',
      model: 'Pixel 9 Pro',
      mobile: true,
      fullVersionList: [
        { brand: 'Not_A Brand', version: '24.0.0.0' },
        { brand: 'Chromium', version: '131.0.6778.86' },
        { brand: 'Google Chrome', version: '131.0.6778.86' },
      ],
    });
    expect(out).toEqual({
      browser: { name: 'Chrome', version: '131.0.6778.86' },
      os: { name: 'Android', version: '15' },
      deviceType: 'mobile',
      deviceModel: 'Pixel 9 Pro',
    });
  });

  it('tells Windows 11 from Windows 10 and reads the real macOS version', () => {
    const win = applyClientHints(parseUserAgent(UA.edgeWin), { platform: 'Windows', platformVersion: '15.0.0' });
    expect(win.os).toEqual({ name: 'Windows', version: '11' });
    expect(applyClientHints(parseUserAgent(UA.edgeWin), { platform: 'Windows', platformVersion: '10.0.0' }).os).toEqual({ name: 'Windows', version: '10' });
    const mac = applyClientHints(parseUserAgent(UA.chromeMac), { platform: 'macOS', platformVersion: '15.1.0' });
    expect(mac.os).toEqual({ name: 'macOS', version: '15.1' });
    expect(mac.deviceModel).toBe('Mac');
  });

  it('keeps a fuller version from the User-Agent over a major-only hint', () => {
    const out = applyClientHints(parseUserAgent(UA.edgeWin), { platform: 'Windows', brands: [{ brand: 'Microsoft Edge', version: '131' }] });
    expect(out.browser).toEqual({ name: 'Edge', version: '131.0.2903.70' });
    expect(out.os).toEqual({ name: 'Windows', version: '10/11' });
  });

  it('keeps an emulated Safari when Chromium hints disagree', () => {
    const out = applyClientHints(parseUserAgent(UA.safariIphone), { brands: [{ brand: 'Chromium', version: '131' }] });
    expect(out.browser).toEqual({ name: 'Safari', version: '18.2' });
  });

  it('leaves the parse alone without hints', () => {
    const parsed = parseUserAgent(UA.safariIphone);
    expect(applyClientHints(parsed, null)).toBe(parsed);
  });
});

describe('labels', () => {
  it('format the browser, OS and device for display', () => {
    const ctx = parseUserAgent(UA.safariIphone);
    expect(browserLabel(ctx)).toBe('Safari 18.2');
    expect(osLabel(ctx)).toBe('iOS 18.2');
    expect(deviceLabel(ctx)).toBe('iPhone (mobile)');
    expect(deviceLabel(parseUserAgent(UA.firefoxWin))).toBe('desktop');
    expect(browserLabel({})).toBe('Unknown');
  });

  it('build the card badge from viewport, browser and OS', () => {
    const mac = applyClientHints(parseUserAgent(UA.chromeMac), { platform: 'macOS', platformVersion: '27.2.1' });
    expect(contextBadge({ viewport: { w: 1420, h: 786 }, ...mac })).toBe('1420 × 786, Chrome, macOS 27.2.1');
    expect(contextBadge({ viewport: { w: 390, h: 844 } })).toBe('390 × 844');
  });
});
