import type { FrameBlock } from '@stagepin/shared/framing';
import { pagePathOf } from '@stagepin/shared/page';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { loadPageTools } from './auto-capture';
import { CloseIcon, line } from './icons';
import { clampWidth, FRAME_NAME, MAX_WIDTH, MIN_WIDTH, type FramedPage } from './frame';

const PHONE = 375;
const TABLET = 820;
/** Up to this width it is a phone, for the two buttons. */
const PHONE_MAX = 480;
const TABLET_MAX = 1024;
const DEVICES: [name: string, width: number][] = [
  ['Galaxy S25', 360],
  ['iPhone SE', PHONE],
  ['iPhone 16', 393],
  ['Pixel 9', 412],
  ['iPhone 16 Pro Max', 440],
  ['iPad mini', 744],
  ['iPad', TABLET],
  ['iPad Pro 12.9″', TABLET_MAX],
];
/** A widget in the frame that has not answered by then is not there. */
const ANSWER_MS = 6_000;

type Props = {
  frameRef: RefObject<HTMLIFrameElement | null>;
  host: HTMLElement;
  src: string;
  width: number;
  /** The page whose widget answered last, or null until one has. */
  framed: FramedPage | null;
  left: number;
  /** In Comment mode the bar is below. */
  bar: boolean;
  onWidth: (width: number) => void;
  onClose: () => void;
};

/** The page in a frame as wide as a phone or a tablet, with the sizes above it, as in Pastel. */
export function Stage({ frameRef, host, src, width, framed, left, bar, onWidth, onClose }: Props) {
  const first = useRef(src);
  const [state, setState] = useState<'loading' | 'shown' | 'blocked'>('loading');
  const [why, setWhy] = useState<FrameBlock | null>(null);
  /** The page the frame is opening: nothing can be read from the frame once it is refused. */
  const target = useRef(src);
  const [silent, setSilent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useHiddenPage(host);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!framed) return;
    setState('shown');
    setSilent(false);
  }, [framed]);

  /** The path in the frame, or null when it is another site or a page that refuses to be framed. */
  const pathInside = () => {
    try {
      return frameRef.current?.contentDocument ? pagePathOf(frameRef.current.contentWindow!.location.pathname) : null;
    } catch {
      return null;
    }
  };
  const latest = useRef(framed);
  latest.current = framed;
  const onLoad = () => {
    clearTimeout(timer.current);
    setWhy(null);
    if (pathInside() === null) {
      setState('blocked');
      const url = target.current;
      loadPageTools()
        .then((tools) => tools.whyBlocked(url))
        .then((found) => url === target.current && setWhy(found))
        .catch(() => {});
      return;
    }
    setState('shown');
    frameRef.current!.contentDocument!.addEventListener(
      'click',
      (e) => {
        const link = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
        if (link) target.current = link.href;
      },
      true,
    );
    timer.current = setTimeout(() => setSilent(latest.current?.path !== pathInside()), ANSWER_MS);
  };

  const drag = useRef<{ x: number; width: number } | null>(null);
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  return (
    <section class="stage" aria-label="Responsive view" style={{ left: `${left}px`, bottom: bar ? 'var(--bar)' : 0 }}>
      <div class="stage-bar" role="group" aria-label="Screen size">
        <button type="button" class="tool" aria-label="Phone" title="Phone" aria-pressed={width <= PHONE_MAX} onClick={() => onWidth(PHONE)}>
          <PhoneIcon />
        </button>
        <button
          type="button"
          class="tool"
          aria-label="Tablet"
          title="Tablet"
          aria-pressed={width > PHONE_MAX && width <= TABLET_MAX}
          onClick={() => onWidth(TABLET)}
        >
          <svg {...line}>
            <rect x="2.5" y="1.5" width="11" height="13" rx="1.5" />
            <path d="M7.5 12.3h1" />
          </svg>
        </button>
        <span class="stage-line" />
        <WidthField width={width} onWidth={onWidth} />
        <select
          aria-label="Device"
          value={DEVICES.find(([, w]) => w === width)?.[0] ?? ''}
          onChange={(e) => {
            const device = DEVICES.find(([name]) => name === e.currentTarget.value);
            if (device) onWidth(device[1]);
          }}
        >
          <option value="" disabled hidden>
            Custom
          </option>
          {DEVICES.map(([name]) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" class="tool stage-close" aria-label="Close responsive view" title="Back to full width" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      {silent && state === 'shown' && (
        <p class="stage-note" role="status">
          Comments are not available on this page.
        </p>
      )}
      <div class="stage-view">
        <div class={`stage-frame${dragging ? ' dragging' : ''}`} style={{ width: `${width}px` }}>
          <iframe ref={frameRef} name={FRAME_NAME} title={`The page at ${width} pixels wide`} src={first.current} onLoad={onLoad} />
          {state === 'loading' && <p class="stage-cover">Loading…</p>}
          {state === 'blocked' && (
            <div class="stage-cover" role="alert">
              <p>This page cannot be shown in the responsive view.</p>
              {why && (
                <p>
                  To allow it, change the site’s {why.header} header from <code>{why.from}</code> to <code>{why.to}</code>.
                </p>
              )}
              <button
                type="button"
                class="btn small"
                onClick={() => {
                  if (!framed) return onClose();
                  setState('loading');
                  target.current = framed.url;
                  frameRef.current?.contentWindow?.location.replace(framed.url);
                }}
              >
                {framed ? 'Back to the last page' : 'Close'}
              </button>
            </div>
          )}
          <div
            class="stage-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="Page width"
            aria-valuenow={width}
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={MAX_WIDTH}
            tabIndex={0}
            title="Drag to change the width"
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              onWidth(clampWidth(width + step * (e.shiftKey ? 10 : 1)));
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, width };
              setDragging(true);
            }}
            onPointerMove={(e) => {
              // The page is centred: each side takes half of the change.
              if (drag.current) onWidth(clampWidth(drag.current.width + 2 * (e.clientX - drag.current.x)));
            }}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
        </div>
      </div>
    </section>
  );
}

/** Typed freely; the page follows once the number makes sense, and the field settles on leaving it. */
function WidthField({ width, onWidth }: { width: number; onWidth: (width: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const settle = () => {
    if (text !== null && text.trim()) onWidth(clampWidth(Number(text)));
    setText(null);
  };
  return (
    <label class="stage-width">
      <input
        type="text"
        inputMode="numeric"
        aria-label="Width in pixels"
        maxLength={4}
        value={text ?? String(width)}
        onInput={(e) => {
          const next = e.currentTarget.value.replace(/\D/g, '');
          e.currentTarget.value = next;
          setText(next);
          if (next && clampWidth(Number(next)) === Number(next)) onWidth(Number(next));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') settle();
        }}
        onBlur={settle}
      />
      px
    </label>
  );
}

/** The page itself lies under the view: it does not scroll and cannot be tabbed into. */
function useHiddenPage(host: HTMLElement) {
  // Layout effect: the page is itself again in the same moment the view closes.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const was = [root.style.getPropertyValue('overflow'), root.style.getPropertyPriority('overflow')] as const;
    root.style.setProperty('overflow', 'hidden', 'important');
    const hidden = Array.from(document.body.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el !== host && !el.inert);
    for (const el of hidden) el.inert = true;
    return () => {
      root.style.setProperty('overflow', was[0], was[1]);
      if (!root.getAttribute('style')) root.removeAttribute('style');
      for (const el of hidden) el.inert = false;
    };
  }, []);
}

export function PhoneIcon() {
  return (
    <svg {...line}>
      <rect x="4" y="1.5" width="8" height="13" rx="1.5" />
      <path d="M7.5 12.3h1" />
    </svg>
  );
}
