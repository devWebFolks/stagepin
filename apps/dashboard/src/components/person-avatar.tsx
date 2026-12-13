import { API_URL } from '../api';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Full URL of an avatar path from the API (`/v1/avatars/...`). */
export function avatarUrl(path: string | null | undefined): string | undefined {
  return path ? `${API_URL}${path}` : undefined;
}

/** A person's picture, or their initials while it loads or when they have none. */
export function PersonAvatar({ name, src, className }: { name: string; src?: string | null | undefined; className?: string }) {
  const url = avatarUrl(src);
  return (
    <Avatar className={cn('size-7', className)}>
      {url && <AvatarImage src={url} alt="" />}
      <AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
    </Avatar>
  );
}
