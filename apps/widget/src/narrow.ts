// Makes the page's CSS answer as in a narrower window. The window itself keeps its width
// while the sidebar is open, so width conditions are moved up by the width of the sidebar
// and vw units are made smaller. Shared by the dock (live rules) and the screenshot (text).

const LENGTH = /(\d*\.?\d+)(px|r?em)\b/gi;
const WIDTH_FEATURE = /(^|[^\w-])(min-|max-)?width\b/i;

/** "(max-width: 991px)" for a page that is `by` pixels narrower than the window. */
export function narrowMedia(media: string, by: number): string {
  return media.replace(/\([^()]*\)/g, (feature) =>
    WIDTH_FEATURE.test(feature) ? feature.replace(LENGTH, (_, n: string, unit: string) => `${Number(n) * (unit.toLowerCase() === 'px' ? 1 : 16) + by}px`) : feature,
  );
}

// Addresses and strings are matched first, to be left as they are.
const VW = /url\([^)]*\)|"[^"]*"|'[^']*'|(^|[^\w.\\#-])([+-]?(?:\d+\.?\d*|\.\d+))([dsl]?v[wi])\b/gi;

/** vw units as a part `ratio` of themselves. */
export function narrowUnits(css: string, ratio: number): string {
  return css.replace(VW, (whole, before: string | undefined, n: string, unit: string) => (unit ? `${before}${+(Number(n) * ratio).toFixed(5)}${unit}` : whole));
}

/** The source of a whole stylesheet. */
export function narrowCss(css: string, by: number): string {
  return narrowUnits(
    css.replace(/@media[^{;]*/gi, (media) => narrowMedia(media, by)),
    1 - by / window.innerWidth,
  );
}

type Part = CSSRule & { media?: MediaList; styleSheet?: CSSStyleSheet | null; style?: CSSStyleDeclaration; cssRules?: CSSRuleList };

/** The same for the rules of the open page, with a way back. */
export class NarrowSheets {
  private undo: (() => void)[] = [];
  private seen = new Set<object>();
  /** A stylesheet on another host without CORS: its rules cannot be read or changed. */
  unreadable = false;

  /** Also finds the rules that were added since the last call. */
  apply(by: number) {
    const ratio = 1 - by / window.innerWidth;
    const media = (list: MediaList) => {
      const was = list.mediaText;
      const next = narrowMedia(was, by);
      if (next === was) return;
      list.mediaText = next;
      this.undo.push(() => (list.mediaText = was));
    };
    const units = (style: CSSStyleDeclaration) => {
      if (!/v[wi]\b/i.test(style.cssText)) return;
      for (const longhand of Array.from(style)) {
        // A shorthand with a variable in it leaves its longhands empty.
        const name = style.getPropertyValue(longhand) ? longhand : longhand.split('-')[0]!;
        const was = style.getPropertyValue(name);
        const next = narrowUnits(was, ratio);
        if (!name || next === was) continue;
        const priority = style.getPropertyPriority(name);
        style.setProperty(name, next, priority);
        this.undo.push(() => style.setProperty(name, was, priority));
      }
    };
    const sheet = (s: CSSStyleSheet) => {
      if (!this.seen.has(s)) {
        this.seen.add(s);
        if (s.media) media(s.media);
      }
      try {
        walk(s.cssRules);
      } catch {
        this.unreadable = true;
      }
    };
    const walk = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules) as Part[]) {
        if (rule.styleSheet) sheet(rule.styleSheet);
        if (this.seen.has(rule)) continue;
        this.seen.add(rule);
        // An imported sheet shares its conditions with the rule, done above.
        if (rule.media && !rule.styleSheet) media(rule.media);
        if (rule.style) units(rule.style);
        if (rule.cssRules) walk(rule.cssRules);
      }
    };
    for (const s of [...Array.from(document.styleSheets), ...(document.adoptedStyleSheets ?? [])]) sheet(s);
  }

  restore() {
    for (const back of this.undo.reverse()) back();
    this.undo = [];
    this.seen.clear();
    this.unreadable = false;
  }
}
