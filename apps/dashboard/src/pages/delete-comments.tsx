import { useState } from 'react';
import type { ProjectCommentRow } from '@stagepin/shared/schemas';
import { ErrorText } from '@/components/page';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { errorText } from '@/lib/errors';

type Props = {
  /** The comments to ask about; null keeps the dialog closed. */
  rows: ProjectCommentRow[] | null;
  onDelete: (rows: ProjectCommentRow[]) => Promise<void>;
  onClose: () => void;
};

/** Asks before comments are deleted for good. Stays open with the reason when that fails. */
export function DeleteComments({ rows, onDelete, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What was asked about last, so the text does not change while the dialog fades out.
  const [shown, setShown] = useState<ProjectCommentRow[]>([]);
  if (rows && rows !== shown) {
    setShown(rows);
    setError(null);
  }
  const one = shown.length === 1 ? shown[0] : undefined;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onDelete(shown);
      onClose();
    } catch (err) {
      setError(errorText(err, one ? 'Could not delete the comment' : 'Could not delete the comments'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={rows !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {one ? `comment #${one.number}` : `${shown.length} comments`}?</AlertDialogTitle>
          <AlertDialogDescription>
            {one ? 'It disappears for your team and the client, with its replies and images.' : 'They disappear for your team and the client, with their replies and images.'}{' '}
            This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <ErrorText>{error}</ErrorText>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void confirm()}>
            Delete {one ? 'comment' : `${shown.length} comments`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
