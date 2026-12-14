import { useRef, useState } from 'preact/hooks';
import type { RoundApproval } from '@stagepin/shared/schemas';
import { useFocusTrap } from './focus';
import { errorMessage, exactTime } from './util';

type Props = {
  roundName: string;
  approval: RoundApproval;
  needsName: boolean;
  onSubmit: (approved: boolean, name?: string) => Promise<void>;
  onClose: () => void;
};

/**
 * The client signs the round off: what that means, what is still open, then the record of
 * it with a way back. The same dialog shows both, so the answer appears where they clicked.
 */
export function ApproveDialog({ roundName, approval, needsName, onSubmit, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFocusTrap(ref, { onEscape: onClose });

  const { open, approvedAt } = approval;
  const ready = approvedAt !== null || !needsName || name.trim().length > 0;

  const run = async (approved: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(approved, approved && needsName ? name.trim() : undefined);
    } catch (err) {
      setError(errorMessage(err, 'Could not save it. Try again.'));
    } finally {
      setBusy(false);
      // The button that was pressed may be gone, and with it the keyboard focus.
      ref.current?.focus({ preventScroll: true });
    }
  };

  const title = approvedAt ? `You approved ${roundName}` : `Approve ${roundName}?`;
  return (
    <>
      <div class="scrim" aria-hidden="true" onClick={onClose} />
      <div ref={ref} class="approve" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            if (approvedAt) onClose();
            else void run(true);
          }}
        >
          <div aria-live="polite">
            <h2>{title}</h2>
            <p>
              {approvedAt
                ? `${exactTime(approvedAt)}. The team can see your approval.`
                : 'This tells the team that you are happy with the changes and the round is finished.'}
            </p>
            {!approvedAt && open > 0 && (
              <p class="open-note">
                {open === 1 ? '1 comment is still open.' : `${open} comments are still open.`} You can approve anyway, the team keeps
                seeing {open === 1 ? 'it' : 'them'}.
              </p>
            )}
          </div>
          {!approvedAt && needsName && (
            <label class="field">
              <span>Your name</span>
              <input type="text" autoComplete="name" maxLength={60} value={name} onInput={(e) => setName(e.currentTarget.value)} />
            </label>
          )}
          {error && (
            <div class="error" role="alert">
              {error}
            </div>
          )}
          <div class="row">
            {approvedAt ? (
              <button type="button" class="btn" disabled={busy} onClick={() => void run(false)}>
                Withdraw approval
              </button>
            ) : (
              <button type="button" class="btn" onClick={onClose}>
                Cancel
              </button>
            )}
            <button type="submit" class="btn primary" disabled={busy || !ready}>
              {approvedAt ? 'Done' : busy ? 'Approving…' : 'Approve'}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
