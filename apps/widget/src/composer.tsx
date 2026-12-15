import { useEffect, useRef, useState } from 'preact/hooks';
import { canCaptureTab, captureTab } from './capture-tab';
import { ACCEPTED_TYPES, isAcceptedImage, isStorableImage, prepareScreenshot } from './image';
import { SCREENSHOT_MAX_BYTES } from './limits';
import { useFocusTrap } from './focus';
import { BAR_HEIGHT, errorMessage } from './util';
import { looksLikeEmail, type GuestProfile } from './session';

export type ComposerDraft = { x: number; y: number; key: number };

type Props = {
  draft: ComposerDraft;
  host: HTMLElement;
  /** A guest who has not given a name and an email yet. */
  needsProfile: boolean;
  /** A guest's current (or remembered) name and email; null for members. */
  profile: GuestProfile | null;
  onCancel: () => void;
  /** The automatic screenshot is on: take it now, while the page is as the reviewer saw it. */
  onAutoScreenshot: () => void;
  onSubmit: (input: { body: string; profile?: GuestProfile; image: Blob | null; autoScreenshot: boolean }) => Promise<void>;
};

const WIDTH = 320;
const AUTO_KEY = 'stagepin:auto-screenshot';

// On by default; remembers the reviewer's choice on this browser once they turn it off.
function readAuto(): boolean {
  try {
    return window.localStorage.getItem(AUTO_KEY) !== '0';
  } catch {
    return true;
  }
}

function writeAuto(on: boolean): void {
  try {
    if (on) window.localStorage.removeItem(AUTO_KEY);
    else window.localStorage.setItem(AUTO_KEY, '0');
  } catch {
    // Storage can be blocked; the choice then lasts for this composer only.
  }
}
const HEIGHT = 330;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function firstImage(list: DataTransferItemList | FileList | null | undefined): File | null {
  if (!list) return null;
  for (const entry of Array.from(list as ArrayLike<DataTransferItem | File>)) {
    const file = entry instanceof File ? entry : entry.kind === 'file' ? entry.getAsFile() : null;
    if (file && isAcceptedImage(file)) return file;
  }
  return null;
}

/** Popover next to the click point: a guest's name and email, text, screenshot (paste, drop or pick). */
export function Composer({ draft, host, needsProfile, profile, onCancel, onAutoScreenshot, onSubmit }: Props) {
  // A guest who has given their details sees "Commenting as …" and can change them.
  const [editing, setEditing] = useState(needsProfile);
  const [name, setName] = useState(profile?.name ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const [body, setBody] = useState('');
  const [image, setImage] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [auto, setAuto] = useState(readAuto);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusTrap(formRef, { initial: false });

  useEffect(() => {
    const first = !editing ? textRef.current : !name.trim() ? nameRef.current : !email.trim() ? emailRef.current : textRef.current;
    first?.focus({ preventScroll: true });
    // Focus once per opened composer, not on every keystroke.
  }, [draft.key, editing]);

  useEffect(() => {
    if (auto) onAutoScreenshot();
  }, [auto, draft.key]);

  useEffect(() => {
    if (!image) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const attach = (file: File | null) => {
    if (!file) return;
    setError(null);
    if (!isAcceptedImage(file)) return setError('Use a PNG, JPEG, WebP, AVIF or HEIC image');
    if (file.size > SCREENSHOT_MAX_BYTES) return setError('The image is larger than 5 MB');
    if (isStorableImage(file)) return setImage(file);
    // AVIF and HEIC are converted right away so that the preview works in every browser.
    setBusy(true);
    prepareScreenshot(file)
      .then(setImage)
      .catch((err) => setError(errorMessage(err, 'Could not read the image')))
      .finally(() => setBusy(false));
  };

  const left = clamp(draft.x + 12, 8, window.innerWidth - Math.min(WIDTH, window.innerWidth - 16) - 8);
  // The name and email fields make the popover taller.
  const top = clamp(draft.y + 12, 8, window.innerHeight - BAR_HEIGHT - (editing ? HEIGHT + 90 : HEIGHT) - 8);
  const profileReady = !editing || (name.trim().length > 0 && looksLikeEmail(email));
  const ready = body.trim().length > 0 && profileReady;

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const details = editing ? { profile: { name: name.trim(), email: email.trim() } } : {};
      await onSubmit({ body: body.trim(), ...details, image, autoScreenshot: auto && !image });
    } catch (err) {
      setError(errorMessage(err, 'Could not save the comment'));
      setBusy(false);
    }
  };

  return (
    <form
      ref={formRef}
      class={`composer${dragging ? ' dragging' : ''}`}
      style={{ left: `${left}px`, top: `${top}px` }}
      aria-label="New comment"
      onSubmit={submit}
      onPaste={(e) => {
        const file = firstImage(e.clipboardData?.items);
        if (file) {
          e.preventDefault();
          attach(file);
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        attach(firstImage(e.dataTransfer?.files));
      }}
    >
      {editing && (
        <div class="profile-fields">
          <label class="field">
            <span>Your name</span>
            <input
              ref={nameRef}
              type="text"
              autoComplete="name"
              maxLength={60}
              value={name}
              onInput={(e) => setName(e.currentTarget.value)}
            />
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
      {!editing && profile && (
        <div class="as-line">
          <span>
            Commenting as <strong>{profile.name}</strong>
          </span>
          <button type="button" class="link" onClick={() => setEditing(true)}>
            Change
          </button>
        </div>
      )}
      <textarea
        ref={textRef}
        aria-label="Comment"
        placeholder="Leave a comment. Paste or drop an image."
        maxLength={5000}
        value={body}
        onInput={(e) => setBody(e.currentTarget.value)}
      />
      {preview && (
        <div class="attach-preview">
          <img src={preview} alt="Image to attach" />
          <button type="button" class="btn" onClick={() => setImage(null)}>
            Remove
          </button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept={`${ACCEPTED_TYPES.join(',')},.heic,.heif,.avif`}
        class="visually-hidden"
        tabIndex={-1}
        aria-label="Image file"
        onChange={(e) => {
          attach(e.currentTarget.files?.[0] ?? null);
          e.currentTarget.value = '';
        }}
      />
      {!image && (
        <label class="check">
          <input
            type="checkbox"
            checked={auto}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              setAuto(on);
              writeAuto(on);
            }}
          />
          <span>Add a screenshot of this screen automatically</span>
        </label>
      )}
      {error && (
        <div class="error" role="alert">
          {error}
        </div>
      )}
      <div class="row">
        <button type="button" class="btn" onClick={() => fileRef.current?.click()}>
          {image ? 'Replace image' : 'Add image'}
        </button>
        {__SCREENSHOT_SPIKE__ && canCaptureTab() && (
          <button
            type="button"
            class="btn"
            onClick={() => {
              captureTab(host)
                .then((blob) => {
                  setError(null);
                  setImage(blob);
                })
                .catch(() => setError('Tab capture was cancelled'));
            }}
          >
            Capture tab
          </button>
        )}
        <span class="spacer" />
        <button type="button" class="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="btn primary" disabled={busy || !ready}>
          {busy && auto && !image ? 'Posting…' : 'Post'}
        </button>
      </div>
    </form>
  );
}
