// Drawings for the empty pages. One style for all of them: thick round outlines, solid dark
// shading on the right side, and the colours of the logo for what matters in the picture.

const PIN = 'M0 36A36 36 0 1 1 36 72H6a6 6 0 0 1-6-6Z';
/** The star of the logo, for the middle of the pin. */
const STAR = 'M32.9 28.52L34.6 20.92A1.44 1.44 0 0 1 37.4 20.92L39.1 28.52L45.67 24.34A1.44 1.44 0 0 1 47.66 26.33L43.48 32.9L51.08 34.6A1.44 1.44 0 0 1 51.08 37.4L43.48 39.1L47.66 45.67A1.44 1.44 0 0 1 45.67 47.66L39.1 43.48L37.4 51.08A1.44 1.44 0 0 1 34.6 51.08L32.9 43.48L26.33 47.66A1.44 1.44 0 0 1 24.34 45.67L28.52 39.1L20.92 37.4A1.44 1.44 0 0 1 20.92 34.6L28.52 32.9L24.34 26.33A1.44 1.44 0 0 1 26.33 24.34Z';
const SPARKLE = 'c1.5 6 3 7.5 9 9c-6 1.5-7.5 3-9 9c-1.5-6-3-7.5-9-9c6-1.5 7.5-3 9-9z';
const CURSOR = 'M173 115l34 12.5-14.5 7-7 14.5z';

function BrandGradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="1" x2="1" y2="0.6">
        <stop style={{ stopColor: 'var(--primary)' }} />
        <stop offset="1" style={{ stopColor: 'var(--ring)' }} />
      </linearGradient>
    </defs>
  );
}

/** A website in a browser window with a pin on it. */
export function WebsiteWithPin({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 184" fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <BrandGradient id="website-pin" />
      <circle cx="116" cy="98" r="84" className="fill-accent" />
      <g className="stroke-foreground">
        <rect x="44" y="46" width="156" height="116" rx="13" className="fill-foreground" />
        <rect x="32" y="46" width="156" height="116" rx="13" className="fill-card" />
        <path d="M32 70H188" />
        <path d="M46 58h.01M56 58h.01M66 58h.01" strokeWidth="6" />
        <rect x="47" y="85" width="62" height="46" rx="6" />
        <path d="M50 128l16-20 11 12 8-8 21 18z" strokeWidth="2" className="fill-foreground" />
        <circle cx="92" cy="98" r="4.5" stroke="none" className="fill-foreground" />
        <path d="M124 112H158M124 125H148M47 146H80M92 146H109" />
        <path d="M219 24l7-5M224 46h9M206 8l3-5" />
      </g>
      <g transform="translate(138 12)">
        <path d={PIN} strokeWidth="14" className="stroke-card" />
        <path d={PIN} fill="url(#website-pin)" className="stroke-foreground" />
        <path d={STAR} strokeWidth="3.5" className="fill-spark stroke-foreground" />
        <path d="M12 30A25 25 0 0 1 24 14" strokeWidth="4" className="stroke-card" />
      </g>
      <path d={CURSOR} strokeWidth="14" className="stroke-card" />
      <path d={CURSOR} className="fill-card stroke-foreground" />
      <path d={`M22 24${SPARKLE}`} strokeWidth="3.5" className="fill-spark stroke-foreground" />
      <path d="M14 128v10M9 133h10" className="stroke-primary" />
      <circle cx="224" cy="106" r="5" strokeWidth="4" className="stroke-primary" />
    </svg>
  );
}

/** A finished website going into an archive box. */
export function WebsiteInBox({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 184" fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <BrandGradient id="website-done" />
      <circle cx="116" cy="94" r="84" className="fill-accent" />
      <g className="stroke-foreground">
        <rect x="70" y="22" width="100" height="90" rx="10" className="fill-foreground" />
        <rect x="62" y="22" width="100" height="90" rx="10" className="fill-card" />
        <path d="M62 41H162" />
        <path d="M73 32h.01M82 32h.01M91 32h.01" strokeWidth="5" />
        <rect x="75" y="53" width="36" height="28" rx="5" />
        <path d="M78 78l9-11 7 7 5-5 9 9z" strokeWidth="2" className="fill-foreground" />
        <path d="M124 57H148M124 69H140" />
        <path d="M52 108H192V154a10 10 0 0 1-10 10H62a10 10 0 0 1-10-10Z" className="fill-foreground" />
        <path d="M40 108H180V154a10 10 0 0 1-10 10H50a10 10 0 0 1-10-10Z" className="fill-card" />
        <rect x="30" y="88" width="172" height="24" rx="7" className="fill-card" />
        <path d="M190 90.5h6a4 4 0 0 1 4 4v11a4 4 0 0 1-4 4h-6z" strokeWidth="2" className="fill-foreground" />
        <rect x="90" y="126" width="40" height="15" rx="7.5" />
        <path d="M54 150H66" />
        <path d="M214 66l7-4M218 80h8M204 56l3-6" />
      </g>
      <circle cx="172" cy="52" r="22" strokeWidth="14" className="stroke-card" />
      <circle cx="172" cy="52" r="22" fill="url(#website-done)" className="stroke-foreground" />
      <path d="M162 53l7 7 13-14" strokeWidth="5" className="stroke-card" />
      <path d={`M30 34${SPARKLE}`} strokeWidth="3.5" className="fill-spark stroke-foreground" />
      <path d="M18 130v10M13 135h10" className="stroke-primary" />
      <circle cx="218" cy="134" r="5" strokeWidth="4" className="stroke-primary" />
    </svg>
  );
}
