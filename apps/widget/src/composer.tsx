import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { canCaptureTab, captureTab } from './capture-tab';
import { useFocusTrap } from './focus';
import { useFiles } from './files';
import { BAR_HEIGHT, sendOnShortcut } from './util';
import { looksLikeEmail, type GuestProfile } from './session';
import { WriteField, type LoadPeople, type Written } from './write-field';

/** `x` and `y` are the commented spot in the viewport, where the new pin's tip is. */
export type ComposerDraft = { x: number; y: number; key: number };

type Props = {
  draft: ComposerDraft;
  host: HTMLElement;
  /** Where the open sidebar ends. */
  leftEdge: number;
  /** A guest who has not given a name and an email yet. */
  needsProfile: boolean;
  /** A guest's current (or remembered) name and email; null for members. */
  profile: GuestProfile | null;
  loadPeople: LoadPeople;
  /** Where unsent text is kept, see draft.ts. */
  draftFor: string;
  onCancel: () => void;
  /** Called once per opened composer, while the page is as the reviewer saw it. */
  onOpen: () => void;
  onSubmit: (input: Written & { profile?: GuestProfile }) => Promise<void>;
};

const WIDTH = 320;
/** The pin's size, the space beside it and the space to the edges of the window. */
const PIN = 30;
const GAP = 8;
const EDGE = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Beside the new pin, so that it stays in sight: to its right, else to its left. On a narrow
 * screen neither has room, and the form goes under the pin or, near the bottom, over it.
 */
function besidePin({ x, y }: ComposerDraft, height: number, leftEdge: number) {
  const width = Math.min(WIDTH, window.innerWidth - 2 * EDGE);
  const minLeft = leftEdge + EDGE;
  const maxLeft = window.innerWidth - width - EDGE;
  const maxTop = window.innerHeight - BAR_HEIGHT - height - EDGE;
  const right = x + PIN + GAP;
  const left = x - GAP - width;
  if (right <= maxLeft) return { left: Math.max(right, minLeft), top: clamp(y - PIN, EDGE, maxTop) };
  if (left >= minLeft) return { left, top: clamp(y - PIN, EDGE, maxTop) };
  const under = y + GAP;
  return { left: clamp(x, minLeft, maxLeft), top: clamp(under <= maxTop ? under : y - PIN - GAP - height, EDGE, maxTop) };
}

/** The popover's height as it grows with its text and images, so that it can stay on screen. */
export function useHeight(ref: RefObject<HTMLElement | null>, first: number): number {
  const [height, setHeight] = useState(first);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    setHeight(el.offsetHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return height;
}

/** Popover next to the click point: a guest's name and email, then the comment. */
export function Composer({ draft, host, leftEdge, needsProfile, profile, loadPeople, draftFor, onCancel, onOpen, onSubmit }: Props) {
  // A guest who has given their details sees "Commenting as …" and can change them.
  const [editing, setEditing] = useState(needsProfile);
  const [name, setName] = useState(profile?.name ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const files = useFiles();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  useFocusTrap(formRef, { initial: false });

  useEffect(() => {
    const first = !editing ? textRef.current : !name.trim() ? nameRef.current : !email.trim() ? emailRef.current : textRef.current;
    first?.focus({ preventScroll: true });
    // Focus once per opened composer, not on every keystroke.
  }, [draft.key, editing]);

  useEffect(onOpen, [draft.key]);

  const height = useHeight(formRef, 130);
  const { left, top } = besidePin(draft, height, leftEdge);

  return (
    <div
      ref={formRef}
      class={`composer${files.dragging ? ' dragging' : ''}`}
      role="form"
      style={{ left: `${left}px`, top: `${top}px` }}
      aria-label="New comment"
      onPaste={files.onPaste}
      onKeyDown={sendOnShortcut}
      {...files.drop}
    >
      <div class="as-line">
        {!editing && profile ? (
          <>
            <span class="as">
              Commenting as <strong>{profile.name}</strong>
            </span>
            <button type="button" class="link" onClick={() => setEditing(true)}>
              Change
            </button>
          </>
        ) : (
          <span class="as">New comment</span>
        )}
        <button type="button" class="tool" aria-label="Cancel" title="Cancel" onClick={onCancel}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </svg>
        </button>
      </div>
      {editing && (
        <div class="profile-fields">
          <label class="field">
            <span>Your name</span>
            <input ref={nameRef} type="text" autoComplete="name" maxLength={60} value={name} onInput={(e) => setName(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>Email</span>
            <input
              ref={emailRef}
              type="email"
              autoComplete="email"
              inputMode="email"
              maxLength={320}
              value={email}
              onInput={(e) => setEmail(e.currentTarget.value)}
            />
          </label>
          <p class="field-hint">So the team knows it's you on any device.</p>
        </div>
      )}
      <WriteField
        label="Comment"
        placeholder="Leave a comment"
        sendLabel="Post"
        enterSends={false}
        ready={!editing || (name.trim().length > 0 && looksLikeEmail(email))}
        textRef={textRef}
        files={files}
        loadPeople={loadPeople}
        draftFor={draftFor}
        failed="Could not post. Try again."
        onSend={(written) => onSubmit({ ...written, ...(editing ? { profile: { name: name.trim(), email: email.trim() } } : {}) })}
        tools={
          __SCREENSHOT_SPIKE__ &&
          canCaptureTab() && (
            <button
              type="button"
              class="btn small"
              onClick={() => {
                captureTab(host)
                  .then((shot) => files.attach([new File([shot], 'tab.png', { type: shot.type })]))
                  .catch(() => files.setError('Tab capture was cancelled'));
              }}
            >
              Capture tab
            </button>
          )
        }
      />
    </div>
  );
}
