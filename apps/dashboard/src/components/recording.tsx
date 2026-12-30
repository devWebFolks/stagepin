import { useState } from 'react';
import { Loader2Icon, VideoOffIcon } from 'lucide-react';
import { clock, playerAt, type VideoDTO } from '@stagepin/shared/recordings';

/** A screen recording in a comment: the player, and what was said, where a click plays that moment. */
export function Recording({ video }: { video: VideoDTO }) {
  // The place to play from. The count makes a second click on the same phrase play it again.
  const [from, setFrom] = useState<{ at: number; click: number } | null>(null);
  const { player, seconds, state, transcript, transcribing } = video;

  return (
    <section className="flex flex-col gap-3" aria-label="Screen recording">
      {player ? (
        <iframe
          key={from?.click ?? 0}
          src={playerAt(player, from?.at)}
          title={`Screen recording, ${clock(seconds)}`}
          allow="autoplay; fullscreen; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          className="aspect-video w-full rounded-lg border bg-muted"
        />
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border bg-muted text-sm text-muted-foreground" role="status">
          {state === 'failed' ? (
            <>
              <VideoOffIcon className="size-5" aria-hidden="true" />
              The video is not available
            </>
          ) : (
            <>
              <Loader2Icon className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Vimeo is preparing the video, {clock(seconds)}
            </>
          )}
        </div>
      )}
      {transcribing && state !== 'failed' && <p className="text-xs text-muted-foreground">The transcript will show up here in a few minutes.</p>}
      {transcript && transcript.length > 0 && (
        <ol className="flex flex-col">
          {transcript.map((phrase) => (
            <li key={phrase.at}>
              <button
                type="button"
                disabled={!player}
                onClick={() => setFrom((was) => ({ at: phrase.at, click: (was?.click ?? 0) + 1 }))}
                className="flex w-full gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <span className="w-9 flex-none text-primary tabular-nums">{clock(phrase.at)}</span>
                <span className="min-w-0 break-words">{phrase.text}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
