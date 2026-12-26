import { useEffect, useRef, useState } from 'preact/hooks';
import type { CommentDTO } from '@stagepin/shared/schemas';
import { Avatar, avatarSrc } from './avatar';
import { avatarColor, initial } from './initial';
import { DoneIcon, WorkIcon } from './icons';
import { Extras, ScreenMark, spokenState } from './panel';
import { relativeTime } from './util';

/** Long enough that crossing a pin on the way elsewhere opens nothing. */
const PEEK_DELAY = 120;
const PEEK_WIDTH = 240;
/** A preview with all its lines is about this tall; nearer to the top of the window it opens downwards. */
const PEEK_HEIGHT = 200;
const EDGE = 8;
const MAX_FACES = 5;

type Props = {
  comment: CommentDTO;
  x: number;
  y: number;
  selected: boolean;
  /** Something of the page lies over the spot. */
  covered: boolean;
  onToggle: () => void;
};

/** A comment's bubble on the page. Pointing at it shows the comment, a click opens the whole thread. */
export function Pin({ comment: c, x, y, selected, covered, onToggle }: Props) {
  const [peek, setPeek] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => {
    window.clearTimeout(timer.current);
    setPeek(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      class={`pin${c.status === 'resolved' ? ' resolved' : c.inReview ? ' work' : ''}${selected ? ' selected' : ''}${covered ? ' covered' : ''}`}
      data-pin-number={c.number}
      aria-label={`Comment ${c.number} by ${c.authorName}${spokenState(c)}`}
      style={{ transform: `translate(${x}px, ${y}px)`, background: avatarColor(c.authorName) }}
      aria-expanded={selected}
      onPointerEnter={(e) => {
        // Fingers do not hover: a tap opens the thread at once.
        if (e.pointerType === 'mouse') timer.current = window.setTimeout(() => setPeek(true), PEEK_DELAY);
      }}
      onPointerLeave={stop}
      onClick={() => {
        stop();
        onToggle();
      }}
    >
      {c.status === 'resolved' ? (
        <DoneIcon size={20} />
      ) : avatarSrc(c.authorAvatar) ? (
        <PinAvatar comment={c} />
      ) : (
        initial(c.authorName)
      )}
      {c.inReview && (
        <span class="work-mark">
          <WorkIcon size={10} />
        </span>
      )}
      {c.unread && <span class="new-dot" />}
      {peek && !selected && <Peek comment={c} x={x} y={y} />}
    </button>
  );
}

/**
 * The comment as Figma shows it under the pointer: who takes part, the author, the text and
 * how many replies. On top of that what is special about it: unread, in work or resolved. It lies over its pin and is a part of it, so a click anywhere on it opens the thread.
 */
function Peek({ comment: c, x, y }: { comment: CommentDTO; x: number; y: number }) {
  const people = [...new Map([c, ...c.replies].map((m) => [`${m.authorKind}:${m.authorName}`, m])).values()];
  const width = Math.min(PEEK_WIDTH, window.innerWidth - 2 * EDGE);
  const left = Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE)) - x;
  return (
    <span class={`peek${y < PEEK_HEIGHT ? ' down' : ''}`} style={{ width: `${width}px`, marginLeft: `${left}px` }}>
      <span class="faces">
        {people.slice(0, MAX_FACES).map((m) => (
          <Avatar key={`${m.authorKind}:${m.authorName}`} name={m.authorName} src={m.authorAvatar} />
        ))}
        {people.length > MAX_FACES && <span class="more">+{people.length - MAX_FACES}</span>}
        <span class="pills">
          {c.unread && <span class="pill unread">Unread</span>}
          {c.inReview && (
            <span class="pill work">
              <WorkIcon size={12} />
              In work
            </span>
          )}
          {c.status === 'resolved' && (
            <span class="pill done">
              <DoneIcon size={12} />
              Resolved
            </span>
          )}
        </span>
      </span>
      <span class="who">
        <span class="author">{c.authorName}</span>
        <span class="time">{relativeTime(c.createdAt)}</span>
        <ScreenMark comment={c} />
      </span>
      <span class="excerpt">{c.body}</span>
      <Extras comment={c} />
    </span>
  );
}

/** A member's picture inside a pin; falls back to the letter if it fails to load. */
function PinAvatar({ comment: c }: { comment: CommentDTO }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{initial(c.authorName)}</>;
  return <img class="pin-avatar" src={avatarSrc(c.authorAvatar) ?? ''} alt="" onError={() => setFailed(true)} />;
}
