// Drawings for the empty pages. One style for all of them: thick round outlines, solid dark
// shading on the right side, and the colours of the logo for what matters in the picture.

const PIN = 'M0 36A36 36 0 1 1 36 72H6a6 6 0 0 1-6-6Z';
const CURSOR = 'M173 115l34 12.5-14.5 7-7 14.5z';

/** A website in a browser window with a Stagepin pin on it. */
export function WebsiteWithPin({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 184" fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="website-pin" x1="0" y1="1" x2="1" y2="0.6">
          <stop style={{ stopColor: 'var(--primary)' }} />
          <stop offset="1" style={{ stopColor: 'var(--ring)' }} />
        </linearGradient>
      </defs>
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
        <rect x="25" y="25" width="22" height="22" rx="3" transform="rotate(45 36 36)" strokeWidth="4" className="fill-spark stroke-foreground" />
        <path d="M12 30A25 25 0 0 1 24 14" strokeWidth="4" className="stroke-card" />
      </g>
      <path d={CURSOR} strokeWidth="14" className="stroke-card" />
      <path d={CURSOR} className="fill-card stroke-foreground" />
      <path d="M22 24c1.5 6 3 7.5 9 9c-6 1.5-7.5 3-9 9c-1.5-6-3-7.5-9-9c6-1.5 7.5-3 9-9z" strokeWidth="3.5" className="fill-spark stroke-foreground" />
      <path d="M14 128v10M9 133h10" className="stroke-primary" />
      <circle cx="224" cy="106" r="5" strokeWidth="4" className="stroke-primary" />
    </svg>
  );
}
