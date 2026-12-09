import { breakpointFor, parseUserAgent, type Context } from '@stagepin/shared/context';

// navigator.userAgentData is not in every TypeScript DOM lib yet.
type UADataBrand = { brand: string; version: string };
type UAData = { brands?: UADataBrand[]; mobile?: boolean; platform?: string };

const BRAND_NAMES: Record<string, string> = {
  'Google Chrome': 'Chrome',
  'Microsoft Edge': 'Edge',
  Chromium: 'Chrome',
};

const PLATFORM_NAMES: Record<string, string> = {
  macOS: 'macOS',
  Windows: 'Windows',
  Android: 'Android',
  iOS: 'iOS',
  'Chrome OS': 'ChromeOS',
  Linux: 'Linux',
};

/** Device context at the moment a comment is written (spec section 6.6). */
export function captureContext(): Context {
  const ua = navigator.userAgent;
  const parsed = parseUserAgent(ua);
  const uaData = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;

  let browser = parsed.browser;
  let os = parsed.os;
  let deviceType = parsed.deviceType;
  if (uaData) {
    const brands = uaData.brands ?? [];
    const named = brands.find((b) => b.brand === 'Microsoft Edge' || b.brand === 'Google Chrome') ?? brands.find((b) => b.brand === 'Chromium');
    const name = named ? BRAND_NAMES[named.brand] : undefined;
    // Keep the fuller UA version when it agrees on the browser.
    if (named && name) browser = browser?.name === name ? browser : { name, version: named.version };
    const platform = uaData.platform ? PLATFORM_NAMES[uaData.platform] : undefined;
    if (platform && os?.name !== platform) os = { name: platform };
    if (uaData.mobile) deviceType = 'mobile';
  }

  const context: Context = {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    screen: { w: window.screen.width, h: window.screen.height },
    dpr: window.devicePixelRatio || 1,
    scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
    userAgent: ua.slice(0, 1000),
    deviceType,
    touch: navigator.maxTouchPoints > 0,
    language: navigator.language || 'und',
    breakpoint: breakpointFor(window.innerWidth),
  };
  if (browser) context.browser = browser;
  if (os) context.os = os;
  return context;
}
