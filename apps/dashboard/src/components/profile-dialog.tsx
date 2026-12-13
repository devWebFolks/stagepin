import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ImageUpIcon, Loader2Icon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { AVATAR_MAX_LENGTH, type MeResponse, type UpdateProfileInput } from '@stagepin/shared/schemas';
import { api } from '../api';
import { ErrorText } from '@/components/page';
import { PersonAvatar } from '@/components/person-avatar';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorText } from '@/lib/errors';
import { initials } from '@/lib/format';

const AVATAR_SIZE = 128;

/** Shrinks a picked image to a square 128 px PNG data URL, cropped to the centre. */
async function toAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  // WebP keeps photos small; PNG is the fallback where WebP encoding is missing.
  const webp = canvas.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png');
}

/** Edit the member's name and avatar. The name shows on their comments everywhere. */
export function ProfileDialog({
  me,
  open,
  onOpenChange,
  onSaved,
}: {
  me: MeResponse;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (me: MeResponse) => void;
}) {
  const [name, setName] = useState(me.user.displayName ?? '');
  // undefined: keep the current avatar; null: remove it; string: a new picture.
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Start from the saved profile each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setName(me.user.displayName ?? '');
    setAvatar(undefined);
    setError(null);
  }, [open, me]);

  const preview = avatar === undefined ? null : avatar;
  const shownName = name.trim() || me.user.email;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await toAvatarDataUrl(file);
      if (dataUrl.length > AVATAR_MAX_LENGTH) throw new Error('Too large');
      setAvatar(dataUrl);
    } catch {
      setError('Could not read that image. Try a PNG or JPEG.');
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body: UpdateProfileInput = { displayName: name.trim() || null };
    if (avatar !== undefined) body.avatar = avatar;
    try {
      const updated = await api<MeResponse>('PATCH', '/auth/me', body);
      onSaved(updated);
      onOpenChange(false);
      toast.success('Profile saved');
    } catch (err) {
      setError(errorText(err, 'Could not save the profile'));
    } finally {
      setSaving(false);
    }
  };

  const hasAvatar = avatar === undefined ? Boolean(me.user.avatarUrl) : avatar !== null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Profile</DialogTitle>
            <DialogDescription>Your name and picture show on your comments, in the dashboard and on the site.</DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-4">
            {preview ? (
              <Avatar className="size-16">
                <AvatarImage src={preview} alt="" />
                <AvatarFallback>{initials(shownName)}</AvatarFallback>
              </Avatar>
            ) : (
              <PersonAvatar name={shownName} src={avatar === null ? null : me.user.avatarUrl} className="size-16 text-base" />
            )}
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                aria-label="Upload a picture"
                onChange={(e) => {
                  void pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <ImageUpIcon data-icon="inline-start" />
                {hasAvatar ? 'Change picture' : 'Upload picture'}
              </Button>
              {hasAvatar && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setAvatar(null)}>
                  <Trash2Icon data-icon="inline-start" />
                  Remove
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              value={name}
              maxLength={80}
              placeholder={me.user.email.split('@')[0]}
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{me.user.email}</p>
          </div>

          {error && <ErrorText>{error}</ErrorText>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
