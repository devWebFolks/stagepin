/** First letter of the commenter's name, shown on pins and cards like an avatar. */
export function initial(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toLocaleUpperCase() : '?';
}
