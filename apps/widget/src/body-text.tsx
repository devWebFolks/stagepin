import { splitMentions } from '@stagepin/shared/mentions';
import type { MentionDTO } from '@stagepin/shared/schemas';

/** A comment's text with the people mentioned in it picked out. `mentions` is missing from an older API. */
export function BodyText({ text, mentions = [] }: { text: string; mentions?: MentionDTO[] | undefined }) {
  const you = new Set(mentions.filter((m) => m.isYou).map((m) => m.name));
  return (
    <p class="body">
      {splitMentions(text, mentions.map((m) => m.name)).map((part, i) =>
        part.name ? (
          <span key={i} class={`mention${you.has(part.name) ? ' you' : ''}`}>
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </p>
  );
}
