// "@Name" in a comment's text. No zod, so the widget can import this without the schema library.

/** How many people one comment can ping. */
export const MAX_MENTIONS = 10;

export type TextPart = { text: string; /** The name without the @, when the part is a mention. */ name?: string };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Cuts a text at the "@Name"s of these people. "@Anna" is not a mention of Ann. */
export function splitMentions(text: string, names: readonly string[]): TextPart[] {
  // The longest first, so "@Ann Lee" is not read as a mention of Ann.
  const known = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (known.length === 0) return text ? [{ text }] : [];
  // Not after a letter or a digit: that is an email address.
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_.])@(${known.map(escape).join('|')})(?![\\p{L}\\p{N}_])`, 'gu');
  const parts: TextPart[] = [];
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index + match[1]!.length;
    if (at > from) parts.push({ text: text.slice(from, at) });
    parts.push({ text: `@${match[2]}`, name: match[2]! });
    from = at + match[2]!.length + 1;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/** Which of these names the text mentions. */
export function mentionedNames(text: string, names: readonly string[]): Set<string> {
  return new Set(splitMentions(text, names).flatMap((p) => (p.name ? [p.name] : [])));
}
