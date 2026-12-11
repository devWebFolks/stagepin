import { useEffect, useRef, useState } from 'preact/hooks';
import { loadCapture } from './auto-capture';
import { canCaptureTab, captureTab } from './capture-tab';
import { ACCEPTED_TYPES, isAcceptedImage, isStorableImage, prepareScreenshot } from './image';
import { SCREENSHOT_MAX_BYTES } from './limits';
import { useFocusTrap } from './focus';
import { errorMessage } from './util';

export type ComposerDraft = { x: number; y: number; key: number };

type Props = {
  draft: ComposerDraft;
  host: HTMLElement;
  needsName: boolean;
  onCancel: () => void;
  onSubmit: (input: { body: string; name?: string; image: Blob | null; autoScreenshot: boolean }) => Promise<void>;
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

/** Popover next to the click point: optional name, text, screenshot (paste, drop or pick). */
export function Composer({ draft, host, needsName, onCancel, onSubmit }: Props) {
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [image, setImage] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [auto, setAuto] = useState(readAuto);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusTrap(formRef, { initial: false });

  useEffect(() => {
    (needsName ? nameRef.current : textRef.current)?.focus({ preventScroll: true });
  }, [draft.key, needsName]);

  // Warm up the capture bundle so Post does not wait for the download.
  useEffect(() => {
    if (auto) loadCapture().catch(() => undefined);
  }, [auto]);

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
  const top = clamp(draft.y + 12, 8, window.innerHeight - HEIGHT - 8);
  const ready = body.trim().length > 0 && (!needsName || name.trim().length > 0);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ body: body.trim(), ...(needsName ? { name: name.trim() } : {}), image, autoScreenshot: auto && !image });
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
      {needsName && (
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
