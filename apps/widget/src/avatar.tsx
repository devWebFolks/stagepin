import { avatarColor, initial } from './initial';

/** A round letter avatar: the first letter of the name on that person's colour. */
export function Avatar({ name }: { name: string }) {
  return (
    <span class="avatar" style={{ background: avatarColor(name) }} aria-hidden="true">
      {initial(name)}
    </span>
  );
}
