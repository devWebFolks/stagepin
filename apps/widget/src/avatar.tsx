import { useState } from 'preact/hooks';
import type { ViewerDTO } from '@stagepin/shared/schemas';
import { avatarColor, initial } from './initial';

/** Full URL of an avatar path from the API (`/v1/avatars/...`). */
export function avatarSrc(path: string | null | undefined): string | null {
  return path ? `${__API_URL__}${path}` : null;
}

/**
 * A round avatar: the member's picture when they set one, otherwise the first letter of
 * the name on that person's colour. A picture that fails to load falls back to the letter.
 */
export function Avatar({ name, src }: { name: string; src?: string | null | undefined }) {
  const [failed, setFailed] = useState(false);
  const url = avatarSrc(src);
  if (url && !failed) {
    return <img class="avatar" src={url} alt="" aria-hidden="true" onError={() => setFailed(true)} />;
  }
  return (
    <span class="avatar" style={{ background: avatarColor(name) }} aria-hidden="true">
      {initial(name)}
    </span>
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
