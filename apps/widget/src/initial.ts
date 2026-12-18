/** First letter of the commenter's name, shown on pins and avatars. */
export function initial(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toLocaleUpperCase() : '?';
}

const AVATAR_COLORS = ['var(--brand)', '#0e7490', '#b45309', '#be185d', '#15803d', '#7c3aed', '#b91c1c', '#475569'];

/** A stable colour per name, so the same person looks the same in every thread. */
export function avatarColor(name: string): string {
  let hash = 0;
  for (const ch of name.trim().toLocaleLowerCase()) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!;
}
