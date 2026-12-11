import { useEffect, useState, type FormEvent } from 'react';
import { nextRoundName, type VersionDTO, type VersionsResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorText } from '@/lib/errors';

type Props = {
  open: boolean;
  projectId: string;
  current: VersionDTO;
  onOpenChange: (open: boolean) => void;
  onCreated: (versions: VersionDTO[]) => void;
};

/** A new review round: unresolved threads move into it, resolved ones stay as a record. */
export function NextRoundDialog({ open, projectId, current, onOpenChange, onCreated }: Props) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeholder = nextRoundName(current);
  const next = name.trim() || placeholder;

  useEffect(() => {
    if (!open) return;
    setName('');
    setError(null);
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await api<VersionsResponse>('POST', `/projects/${projectId}/versions`, name.trim() ? { name: name.trim() } : {});
      onCreated(res.versions);
    } catch (err) {
      setError(errorText(err, 'Could not start the round'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Start the next round</DialogTitle>
            <DialogDescription>Do this when the fixes are live and you want the client to look again.</DialogDescription>
          </DialogHeader>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
            <li>
              {current.open === 0
                ? 'There are no open comments to carry over.'
                : `${current.open} open ${current.open === 1 ? 'comment moves' : 'comments move'} to ${next}.`}
            </li>
            <li>
              Resolved comments stay in {current.name}. It becomes read-only, and only your team can open it. Clients see {next}.
            </li>
          </ul>
          <div className="flex flex-col gap-2">
            <Label htmlFor="round-name">
              Name <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input id="round-name" maxLength={60} placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            {error && <ErrorText>{error}</ErrorText>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Start {next}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
