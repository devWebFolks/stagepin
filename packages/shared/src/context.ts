// Device context stored in comments.context (spec section 6.6). Pure helpers, no zod,
// so the widget can import them without pulling the schema library.

export type Breakpoint = 'desktop' | 'tablet' | 'mobile-landscape' | 'mobile-portrait';
export type DeviceType = 'desktop' | 'tablet' | 'mobile';

export type Context = {
  viewport: { w: number; h: number };
  screen: { w: number; h: number };
  dpr: number;
  scroll: { x: number; y: number };
  userAgent: string;
  browser?: { name: string; version: string };
  os?: { name: string; version?: string };
  deviceType: DeviceType;
  touch: boolean;
  language: string;
  breakpoint: Breakpoint;
};

/** Webflow-style breakpoints: 992, 768 and 480 px thresholds. */
export function breakpointFor(viewportWidth: number): Breakpoint {
  if (viewportWidth >= 992) return 'desktop';
  if (viewportWidth >= 768) return 'tablet';
  if (viewportWidth >= 480) return 'mobile-landscape';
  return 'mobile-portrait';
}

export type ParsedUserAgent = {
  browser?: { name: string; version: string };
  os?: { name: string; version?: string };
  deviceType: DeviceType;
};

function match(ua: string, re: RegExp): string | undefined {
  return ua.match(re)?.[1];
}

function majorMinor(version: string | undefined): string | undefined {
  if (!version) return undefined;
  return version.replace(/_/g, '.').split('.').slice(0, 2).join('.');
}

/** Small in-house parser for Chrome, Safari, Firefox and Edge on Windows, macOS, iOS and Android. */
export function parseUserAgent(ua: string): ParsedUserAgent {
  const result: ParsedUserAgent = { deviceType: 'desktop' };

  // Browser. Order matters: Edge and Chrome on iOS also say "Safari"; Edge also says "Chrome".
  const edge = match(ua, /\bEdg(?:e|A|iOS)?\/([\d.]+)/);
  const firefox = match(ua, /\b(?:Firefox|FxiOS)\/([\d.]+)/);
  const chrome = match(ua, /\b(?:Chrome|CriOS)\/([\d.]+)/);
  const safari = /\bSafari\//.test(ua) ? match(ua, /\bVersion\/([\d.]+)/) : undefined;
  if (edge) result.browser = { name: 'Edge', version: edge };
  else if (firefox) result.browser = { name: 'Firefox', version: firefox };
  else if (chrome) result.browser = { name: 'Chrome', version: chrome };
  else if (safari) result.browser = { name: 'Safari', version: safari };

  // OS.
  const ios = match(ua, /\b(?:iPhone|CPU) OS ([\d_]+)/) ?? (/\biPad\b/.test(ua) ? match(ua, /OS ([\d_]+)/) : undefined);
  const android = match(ua, /\bAndroid ([\d.]+)/);
  const windows = match(ua, /\bWindows NT ([\d.]+)/);
  const mac = match(ua, /\bMac OS X ([\d_.]+)/);
  if (/\b(iPhone|iPad|iPod)\b/.test(ua)) {
    const version = majorMinor(ios);
    result.os = version ? { name: 'iOS', version } : { name: 'iOS' };
  } else if (/\bAndroid\b/.test(ua)) {
    result.os = android ? { name: 'Android', version: android } : { name: 'Android' };
  } else if (windows) {
    const names: Record<string, string> = { '10.0': '10/11', '6.3': '8.1', '6.2': '8', '6.1': '7' };
    result.os = { name: 'Windows', version: names[windows] ?? windows };
  } else if (/\bMacintosh\b/.test(ua)) {
    const version = majorMinor(mac);
    result.os = version ? { name: 'macOS', version } : { name: 'macOS' };
  }

  // Device type.
  if (/\biPad\b/.test(ua) || (/\bAndroid\b/.test(ua) && !/\bMobile\b/.test(ua))) result.deviceType = 'tablet';
  else if (/\b(iPhone|iPod)\b/.test(ua) || /\bMobile\b/.test(ua)) result.deviceType = 'mobile';

  return result;
}

/** Badge text such as `390 × 844`. */
export function viewportLabel(context: Pick<Context, 'viewport'>): string {
  return `${context.viewport.w} × ${context.viewport.h}`;
}
