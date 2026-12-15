import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ViewerDTO } from '@stagepin/shared/schemas';
import { Avatar } from './avatar';
import { useFocusTrap } from './focus';
import { looksLikeEmail, type GuestProfile } from './session';
import { errorMessage, exactTime, relativeTime } from './util';

/** A dialog in the middle of the screen; Esc, × and a click outside close it. */
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} class="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header>
          <h2>{title}</h2>
          <button type="button" class="tool" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
            </svg>
          </button>
        </header>
        <div class="modal-body">{children}</div>
      </div>
    </div>
  );
}

/** Submits once at a time and shows what went wrong under the fields. */
function useSubmit(run: () => Promise<void>, fallback: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (err) {
      setError(errorMessage(err, fallback));
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p class="error" role="alert">
      {error}
    </p>
  ) : null;
}

/** Members only: open comments move to the new round, resolved ones stay as a record. */
export function NewRoundDialog({ current, onCreate, onClose }: { current: string; onCreate: (name: string) => Promise<void>; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const { busy, error, submit } = useSubmit(() => onCreate(name.trim()), 'Could not start the round');
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  return (
    <Modal title="New round" onClose={onClose}>
      <form onSubmit={submit}>
        <p>
          Ready for the next round of feedback? Open comments move to the new round. Resolved ones stay in {current}, which only your
          team can open from the round menu.
        </p>
        <label class="field">
          New round name (optional)
          <input ref={input} type="text" maxLength={60} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <ErrorLine error={error} />
        <div class="modal-actions">
          <button type="submit" class="btn primary" disabled={busy}>
            {busy ? 'Starting…' : 'Create new round'}
          </button>
          <button type="button" class="btn" onClick={onClose}>
            Never mind
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** The link that lets a client comment, and who has opened the site so far. */
export function ShareDialog({ loadLink, viewers, onClose }: { loadLink: () => Promise<string | null>; viewers: ViewerDTO[]; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    loadLink()
      .catch(() => null)
      .then((url) => {
        if (!alive) return;
        setLink(url);
        setFailed(!url);
      });
    return () => {
      alive = false;
    };
  }, []);
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // No clipboard access on this site: leave the link selected for Ctrl/Cmd+C.
      input.current?.select();
    }
  };
  return (
    <Modal title="Share" onClose={onClose}>
      <label class="field">
        Review link
        <span class="copy-row">
          <input
            ref={input}
            type="text"
            readOnly
            value={link ?? ''}
            placeholder={failed ? '' : 'Loading…'}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button type="button" class="btn primary" disabled={!link} onClick={copy}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </span>
      </label>
      <ErrorLine error={failed ? 'Could not get the link. Close this and try again.' : null} />
      <p class="muted">Anyone with the link can comment after entering their name and email. No account needed.</p>
      <span class="visually-hidden" role="status">
        {copied ? 'Link copied' : ''}
      </span>
      {viewers.length > 0 && (
        <>
          <h3>Viewed by</h3>
          <ul class="people" aria-label="Viewed by">
            {viewers.map((v) => (
              <li key={v.id}>
                <ViewerAvatar viewer={v} />
                <span class="person">
                  <span class="author">
                    {viewerName(v)}
                    {v.isYou && ' (you)'}
                  </span>
                  <span class="time" title={exactTime(v.seenAt)}>
                    {v.online ? 'Here now' : relativeTime(v.seenAt)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

/** A guest's name and email, from the account menu. */
export function ProfileDialog({ profile, onSave, onClose }: { profile: GuestProfile | null; onSave: (p: GuestProfile) => Promise<void>; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(profile?.name ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const { busy, error, submit } = useSubmit(() => onSave({ name: name.trim(), email: email.trim() }), 'Could not save your details');
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  return (
    <Modal title="Your details" onClose={onClose}>
      <form onSubmit={submit}>
        <label class="field">
          Your name
          <input ref={input} type="text" autocomplete="name" maxLength={60} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <label class="field">
          Email
          <input type="email" autocomplete="email" maxLength={320} value={email} onInput={(e) => setEmail(e.currentTarget.value)} />
        </label>
        <ErrorLine error={error} />
        <div class="modal-actions">
          <button type="submit" class="btn primary" disabled={busy || !name.trim() || !looksLikeEmail(email)}>
            Save
          </button>
          <button type="button" class="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function viewerName(v: ViewerDTO): string {
  return v.name ?? 'Guest';
}

/** An avatar with a green dot while the person has the site open. */
export function ViewerAvatar({ viewer: v }: { viewer: ViewerDTO }) {
  return (
    <span class={`viewer${v.online ? ' online' : ''}`}>
      <Avatar name={viewerName(v)} src={v.avatarUrl} />
    </span>
  );
}
