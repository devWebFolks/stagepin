// Part of review-capture.js.
import { applyClientHints, breakpointFor, parseUserAgent, type ClientHints, type Context } from '@stagepin/shared/context';

type UAData = ClientHints & { getHighEntropyValues?: (hints: string[]) => Promise<ClientHints> };

function uaData(): UAData | undefined {
  return (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
}

// Chromium only hands out the real browser version, OS version and device model through
// an async call. Asked once, as soon as this is loaded.
const detailed: Promise<ClientHints | null> = Promise.resolve(
  uaData()?.getHighEntropyValues?.(['fullVersionList', 'platformVersion', 'model']) ?? null,
).catch(() => null); // Denied by a permissions policy: the User-Agent parse is used as it is.

/**
 * Device context at the moment a comment is written (spec section 6.6).
 * beside: the width of the sidebar, when the page is laid out for a window without it.
 */
export async function captureContext(beside = 0): Promise<Context> {
  const width = window.innerWidth - beside;
  const ua = navigator.userAgent;
  const data = uaData();
  const hints: ClientHints | null = (await detailed) ?? (data ? { platform: data.platform, mobile: data.mobile, brands: data.brands } : null);
  const parsed = applyClientHints(parseUserAgent(ua), hints);

  // iPadOS Safari asks for desktop sites by default and then calls itself a Mac.
  if (parsed.deviceModel === 'Mac' && navigator.maxTouchPoints > 1) {
    parsed.deviceModel = 'iPad';
    parsed.deviceType = 'tablet';
    parsed.os = { name: 'iPadOS' };
  }

  const context: Context = {
    viewport: { w: width, h: window.innerHeight },
    screen: { w: window.screen.width, h: window.screen.height },
    dpr: window.devicePixelRatio || 1,
    scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
    userAgent: ua.slice(0, 1000),
    deviceType: parsed.deviceType,
    touch: navigator.maxTouchPoints > 0,
    language: navigator.language || 'und',
    breakpoint: breakpointFor(width),
  };
  if (parsed.browser) context.browser = parsed.browser;
  if (parsed.os) context.os = parsed.os;
  if (parsed.deviceModel) context.deviceModel = parsed.deviceModel;
  return context;
}
