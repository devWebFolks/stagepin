import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { CLIENT_BRAND } from '@stagepin/shared/brand';
import type { CommentDTO, CommentReplyDTO } from '@stagepin/shared/schemas';
import { useFocusTrap } from './focus';
import { loadSibling } from './lazy';
import { looksLikeEmail, type GuestProfile } from './session';
import type { RenderShare, ShareProps } from './share-page';
import { errorMessage } from './util';

type ModalProps = {
  title: string;
  /** The agency's logo along the top, with the title under it. */
  branded?: boolean;
  onClose: () => void;
  children: ComponentChildren;
};

/** A dialog in the middle of the screen; Esc, × and a click outside close it. */
function Modal({ title, branded = false, onClose, children }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} class="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header>
          {branded ? (
            <img class="brand" src={__DASHBOARD_URL__.replace(/\/$/, '') + CLIENT_BRAND.logo} alt={CLIENT_BRAND.name} />
          ) : (
            <h2>{title}</h2>
          )}
          <button type="button" class="tool" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
            </svg>
          </button>
        </header>
        <div class="modal-body">
          {branded && <h2>{title}</h2>}
          {children}
        </div>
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

/** Fills `box` from share-page.tsx; with null it only gets things ready. */
export const showShare = async (box: HTMLElement | null, props: ShareProps) =>
  (await loadSibling<RenderShare>('review-share.js', '__stagepinShare'))(box, props);

/** Invites, the team, the link and who has been here; the contents come with share-page.tsx. */
export function ShareDialog({ onClose, ...props }: ShareProps & { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    showShare(box.current, props).catch(() => setFailed(true));
  }, [props.viewers, props.link, props.failed]);
  return (
    <Modal title="Share" onClose={onClose}>
      <div ref={box} class="share" />
      <ErrorLine error={failed ? 'Could not open this. Close it and try again.' : null} />
    </Modal>
  );
}

/** Asks before a comment or a reply is deleted for good. */
export function DeleteDialog({ target, onDelete, onClose }: { target: CommentDTO | CommentReplyDTO; onDelete: () => Promise<void>; onClose: () => void }) {
  const { busy, error, submit } = useSubmit(onDelete, 'Could not delete. Try again.');
  const root = 'number' in target;
  return (
    <Modal title={root ? `Delete comment #${target.number}?` : 'Delete this reply?'} onClose={onClose}>
      <form onSubmit={submit}>
        <p class="muted">{root && 'Its replies and images go too. '}This cannot be undone.</p>
        <ErrorLine error={error} />
        <div class="modal-actions">
          <button type="submit" class="btn danger" disabled={busy}>
            Delete
          </button>
          <button type="button" class="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

type ProfileProps = {
  /** Asked before the first time in Comment mode, rather than opened from the account menu. */
  joining: boolean;
  profile: GuestProfile | null;
  /** The email they gave when it is on the team: then the way on is to sign in. */
  teamEmail: string | null;
  onSignIn: () => Promise<void>;
  onOtherEmail: () => void;
  onSave: (p: GuestProfile) => Promise<void>;
  onClose: () => void;
};

/** A guest's name and email, or the way in for someone on the team. */
export function ProfileDialog({ joining, profile, teamEmail, onSignIn, onOtherEmail, onSave, onClose }: ProfileProps) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(profile?.name ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const { busy, error, submit } = useSubmit(() => onSave({ name: name.trim(), email: email.trim() }), 'Could not save. Try again.');
  const signIn = useSubmit(onSignIn, 'Sign-in did not finish. Try again.');
  useEffect(() => input.current?.focus({ preventScroll: true }), [teamEmail]);
  if (teamEmail) {
    return (
      <Modal title="Sign in to comment" branded onClose={onClose}>
        <form class="join" onSubmit={signIn.submit}>
          <p>
            <strong>{teamEmail}</strong> is on the team of this site.
          </p>
          <ErrorLine error={signIn.error} />
          <div class="modal-actions">
            <button type="submit" class="btn primary" disabled={signIn.busy}>
              Sign in
            </button>
            <button type="button" class="btn" onClick={onOtherEmail}>
              Use another email
            </button>
          </div>
        </form>
      </Modal>
    );
  }
  return (
    <Modal title={joining ? 'Continue as guest' : 'Your details'} branded={joining} onClose={onClose}>
      <form class={joining ? 'join' : undefined} onSubmit={submit}>
        {joining && <p>Enter your name and email to leave comments.</p>}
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
            {joining ? 'Continue' : 'Save'}
          </button>
          {!joining && (
            <button type="button" class="btn" onClick={onClose}>
              Cancel
            </button>
          )}
        </div>
        {joining && <p class="muted">Only the team sees your email. We write only when someone mentions you.</p>}
        <p class="team-line">
          On the team?{' '}
          <button type="button" class="link" disabled={signIn.busy} onClick={signIn.submit}>
            Sign in
          </button>
        </p>
        <ErrorLine error={signIn.error} />
      </form>
    </Modal>
  );
}
