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
  /** Device model where the browser reveals it: `iPhone`, `iPad`, `Mac`, `Pixel 8`, `SM-S918B`. */
  deviceModel?: string;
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

/**
 * What a comment is about at a glance. A phone is mobile however wide it lies; on a computer it
 * is the width of the page that tells, as in the responsive view or a narrow window.
 */
export function screenKind(deviceType: DeviceType, viewportWidth: number): DeviceType {
  if (deviceType !== 'desktop') return deviceType;
  const breakpoint = breakpointFor(viewportWidth);
  return breakpoint === 'desktop' || breakpoint === 'tablet' ? breakpoint : 'mobile';
}

/** The site card shows the page as on a computer: a screenshot of a narrower window does not count. */
export const SITE_PICTURE_MIN_WIDTH = 992;

export type ParsedUserAgent = {
  browser?: { name: string; version: string };
  os?: { name: string; version?: string };
  deviceType: DeviceType;
  deviceModel?: string;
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

  // Device model. Recent Chrome on Android hides it behind the placeholder "K".
  const apple = match(ua, /\b(iPhone|iPad|iPod)\b/);
  const androidModel = match(ua, /\bAndroid [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?\)/)?.trim();
  if (apple) result.deviceModel = apple;
  else if (androidModel && androidModel !== 'K' && !/^(wv|Mobile|Tablet)$/.test(androidModel)) result.deviceModel = androidModel;
  else if (/\bMacintosh\b/.test(ua)) result.deviceModel = 'Mac';

  return result;
}

/** What `navigator.userAgentData.getHighEntropyValues` returns, as far as we use it. */
export type ClientHints = {
  platform?: string;
  platformVersion?: string;
  model?: string;
  mobile?: boolean;
  fullVersionList?: { brand: string; version: string }[];
  brands?: { brand: string; version: string }[];
};

const HINT_BROWSERS: [brand: string, name: string][] = [
  ['Microsoft Edge', 'Edge'],
  ['Opera', 'Opera'],
  ['Brave', 'Brave'],
  ['Google Chrome', 'Chrome'],
  ['Chromium', 'Chrome'],
];

const HINT_PLATFORMS: Record<string, string> = {
  macOS: 'macOS',
  Windows: 'Windows',
  Android: 'Android',
  iOS: 'iOS',
  'Chrome OS': 'ChromeOS',
  Linux: 'Linux',
};

/**
 * Refines the User-Agent parse with client hints (Chromium browsers only). The frozen
 * User-Agent string reports macOS as 10.15, Windows 11 as 10, the browser version as
 * x.0.0.0 and the Android model as "K"; client hints carry the real values.
 */
export function applyClientHints(parsed: ParsedUserAgent, hints: ClientHints | null | undefined): ParsedUserAgent {
  if (!hints) return parsed;
  const out: ParsedUserAgent = { ...parsed };

  const list = hints.fullVersionList?.length ? hints.fullVersionList : (hints.brands ?? []);
  // Hints only exist in Chromium. A User-Agent that names Safari or Firefox is an
  // emulated device (DevTools, tests), and there the emulated browser is the answer.
  const chromium = !out.browser || !['Safari', 'Firefox'].includes(out.browser.name);
  for (const [brand, name] of chromium ? HINT_BROWSERS : []) {
    const hit = list.find((b) => b.brand === brand);
    if (!hit) continue;
    // A short hint (major only) must not replace a fuller version of the same browser.
    const fuller = out.browser?.name === name && out.browser.version.length > hit.version.length && !/^\d+\.0\.0\.0$/.test(out.browser.version);
    if (!fuller) out.browser = { name, version: hit.version };
    break;
  }

  const platform = hints.platform ? HINT_PLATFORMS[hints.platform] : undefined;
  if (platform) {
    const raw = hints.platformVersion;
    let version: string | undefined;
    if (raw && platform === 'Windows') {
      // Windows 11 reports platformVersion 13 and up; Windows 10 reports 1 to 10.
      const major = Number(raw.split('.')[0]);
      version = major >= 13 ? '11' : major > 0 ? '10' : undefined;
    } else if (raw) {
      // Up to three parts, without trailing zeros: 15.0.0 -> 15, 15.1.0 -> 15.1, 27.2.1 stays.
      version = raw.replace(/_/g, '.').split('.').slice(0, 3).join('.').replace(/(\.0)+$/, '') || undefined;
    }
    const known = out.os?.name === platform ? out.os.version : undefined;
    const final = version ?? known;
    out.os = final ? { name: platform, version: final } : { name: platform };
  }

  const model = hints.model?.trim();
  if (model) out.deviceModel = model.slice(0, 100);
  if (hints.mobile && out.deviceType === 'desktop') out.deviceType = 'mobile';
  return out;
}

type Labelled = Pick<Context, 'browser' | 'os' | 'deviceType' | 'deviceModel'>;

/** `Chrome 131.0.6778.86`, or `Unknown`. */
export function browserLabel(context: Pick<Context, 'browser'>): string {
  return context.browser ? `${context.browser.name} ${context.browser.version}` : 'Unknown';
}

/** `macOS 15.1`, or `Unknown`. */
export function osLabel(context: Pick<Context, 'os'>): string {
  return context.os ? `${context.os.name}${context.os.version ? ` ${context.os.version}` : ''}` : 'Unknown';
}

/** `iPhone (mobile)`, `Pixel 8 (mobile)`, `Mac (desktop)`, or just `desktop`. */
export function deviceLabel(context: Labelled): string {
  return context.deviceModel ? `${context.deviceModel} (${context.deviceType})` : context.deviceType;
}

/** Card badge such as `1420 × 786, Chrome, macOS 27.2.1`; parts that are unknown are left out. */
export function contextBadge(context: Pick<Context, 'viewport' | 'browser' | 'os'>): string {
  const parts = [viewportLabel(context)];
  if (context.browser) parts.push(context.browser.name);
  if (context.os) parts.push(osLabel(context));
  return parts.join(', ');
}

/** Badge text such as `390 × 844`. */
export function viewportLabel(context: Pick<Context, 'viewport'>): string {
  return `${context.viewport.w} × ${context.viewport.h}`;
}
