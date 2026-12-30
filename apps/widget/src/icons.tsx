// Icons used in more than one place, all on a 16 px grid.

/** For icons drawn with lines. */
export const line = {
  viewBox: '0 0 16 16',
  width: 16,
  height: 16,
  'aria-hidden': true,
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 1.4,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const;

export const CloseIcon = () => (
  <svg {...line}>
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  </svg>
);

export const VideoIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...line} width={size} height={size}>
    <rect x="1.5" y="4" width="8.8" height="8" rx="1.8" />
    <path d="M10.3 7l4.2-2.3v6.6L10.3 9" />
  </svg>
);

export const ResolveIcon = () => (
  <svg {...line}>
    <circle cx="8" cy="8" r="6.3" />
    <path d="M5.2 8.2l2 2 3.6-4" />
  </svg>
);

/** In work: a circle half filled, between the empty one of a new task and the full one of a finished one. */
export const WorkIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...line} width={size} height={size}>
    <circle cx="8" cy="8" r="6.2" />
    <path d="M8 4.4a3.6 3.6 0 0 1 0 7.2z" fill="currentColor" stroke="none" />
  </svg>
);

export const DoneIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...line} width={size} height={size}>
    <circle cx="8" cy="8" r="7" fill="currentColor" stroke="none" />
    <path d="M5.2 8.2l2 2 3.6-4" stroke="#fff" />
  </svg>
);
