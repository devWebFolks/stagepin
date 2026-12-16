import { MAX_IMAGES } from '@stagepin/shared/attachments';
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
  /** Called once per opened composer, while the page is as the reviewer saw it. */
  onOpen: () => void;
  onSubmit: (input: { body: string; profile?: GuestProfile; images: Blob[] }) => Promise<void>;
};

const WIDTH = 320;
const HEIGHT = 330;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

type Picked = { blob: Blob; url: string };

/** The image files of a paste; text and anything else in it is left to the browser. */
function pastedImages(items: DataTransferItemList | undefined): File[] {
  return Array.from(items ?? [])
    .map((item) => (item.kind === 'file' ? item.getAsFile() : null))
    .filter((file): file is File => file !== null && isAcceptedImage(file));
}

/** Popover next to the click point: a guest's name and email, text, images (paste, drop or pick). */
export function Composer({ draft, host, needsProfile, profile, onCancel, onOpen, onSubmit }: Props) {
  // A guest who has given their details sees "Commenting as …" and can change them.
  const [editing, setEditing] = useState(needsProfile);
  const [name, setName] = useState(profile?.name ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const [body, setBody] = useState('');
  const [images, setImages] = useState<Picked[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<'adding' | 'posting' | null>(null);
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

  useEffect(onOpen, [draft.key]);

  // Previews live as long as the composer.
  const urls = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const pick = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    setImages((list) => [...list, { blob, url }]);
  };

  const attach = async (files: File[]) => {
    if (files.length === 0 || busy) return;
    const problems = new Set<string>();
    const good = files.filter((file) => {
      if (!isAcceptedImage(file)) problems.add('Use PNG, JPEG, WebP, AVIF or HEIC images');
      else if (file.size > SCREENSHOT_MAX_BYTES) problems.add('An image is larger than 5 MB');
      else return true;
      return false;
    });
    const room = MAX_IMAGES - images.length;
    if (good.length > room) problems.add(`You can add up to ${MAX_IMAGES} images`);
    setError(null);
    setBusy('adding');
    for (const file of good.slice(0, room)) {
      try {
        // AVIF and HEIC are converted right away so that the preview works in every browser.
        const blob = isStorableImage(file) ? file : await prepareScreenshot(file);
        if (!alive.current) return;
        pick(blob);
      } catch (err) {
        problems.add(errorMessage(err, 'Could not read the image'));
      }
    }
    if (!alive.current) return;
    setBusy(null);
    if (problems.size > 0) setError([...problems].join('. '));
  };

  const remove = (picked: Picked) => {
    setImages((list) => list.filter((i) => i !== picked));
    setError(null);
    URL.revokeObjectURL(picked.url);
    urls.current.delete(picked.url);
    textRef.current?.focus({ preventScroll: true });
  };

  const left = clamp(draft.x + 12, 8, window.innerWidth - Math.min(WIDTH, window.innerWidth - 16) - 8);
  // The name and email fields make the popover taller.
  const top = clamp(draft.y + 12, 8, window.innerHeight - BAR_HEIGHT - (editing ? HEIGHT + 90 : HEIGHT) - 8);
  const profileReady = !editing || (name.trim().length > 0 && looksLikeEmail(email));
  const ready = body.trim().length > 0 && profileReady;

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy('posting');
    setError(null);
    try {
      const details = editing ? { profile: { name: name.trim(), email: email.trim() } } : {};
      await onSubmit({ body: body.trim(), ...details, images: images.map((i) => i.blob) });
    } catch (err) {
      setError(errorMessage(err, 'Could not save the comment'));
      setBusy(null);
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
        const files = pastedImages(e.clipboardData?.items);
        if (files.length > 0) {
          e.preventDefault();
          void attach(files);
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
        void attach(Array.from(e.dataTransfer?.files ?? []));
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
        placeholder="Leave a comment. Paste or drop images."
        maxLength={5000}
        value={body}
        onInput={(e) => setBody(e.currentTarget.value)}
      />
      {images.length > 0 && (
        <ul class="picked" aria-label="Images to attach">
          {images.map((picked, i) => (
            <li key={picked.url}>
              <img src={picked.url} alt={`Image ${i + 1} to attach`} />
              <button type="button" aria-label={`Remove image ${i + 1}`} title="Remove" disabled={busy !== null} onClick={() => remove(picked)}>
                <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                  <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={`${ACCEPTED_TYPES.join(',')},.heic,.heif,.avif`}
        class="visually-hidden"
        tabIndex={-1}
        aria-label="Image files"
        onChange={(e) => {
          void attach(Array.from(e.currentTarget.files ?? []));
          e.currentTarget.value = '';
        }}
      />
      {error && (
        <div class="error" role="alert">
          {error}
        </div>
      )}
      <div class="row">
        <button type="button" class="btn" disabled={busy !== null || images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>
          {busy === 'adding' ? 'Adding…' : 'Add images'}
        </button>
        {images.length > 0 && (
          <span class="count" aria-label={`${images.length} of ${MAX_IMAGES} images`}>
            {images.length}/{MAX_IMAGES}
          </span>
        )}
        {__SCREENSHOT_SPIKE__ && canCaptureTab() && (
          <button
            type="button"
            class="btn"
            onClick={() => {
              captureTab(host)
                .then((blob) => {
                  setError(null);
                  pick(blob);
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
        <button type="submit" class="btn primary" disabled={busy !== null || !ready}>
          {busy === 'posting' ? 'Posting…' : 'Post'}
        </button>
      </div>
    </form>
  );
}
