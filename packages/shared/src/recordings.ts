// Screen and voice recordings in comments. Free of zod: the widget's recorder uses this file.

/** Long enough to walk through a few pages, short enough to upload and to watch. */
export const RECORDING_MAX_SECONDS = 5 * 60;
/** Five minutes at the recorder's bitrate take about 100 MB; the rest is room for browsers that ignore it. */
export const RECORDING_MAX_BYTES = 300 * 1024 * 1024;
export const MAX_MOMENTS = 200;

/** What was on screen while someone talked: a page they opened, or an element they clicked or rested the pointer on. */
export type Moment = {
  /** Seconds from the start of the video. */
  at: number;
  kind: 'page' | 'click' | 'point';
  path: string;
  tag?: string | undefined;
  text?: string | undefined;
  selector?: string | undefined;
};

export type Phrase = { at: number; text: string };

export type VideoDTO = {
  /** The player's address for a frame. Null while the video is being prepared or when that failed. */
  player: string | null;
  seconds: number;
  state: 'processing' | 'ready' | 'failed';
  /** Null while there is none, see `transcribing`. */
  transcript: Phrase[] | null;
  transcribing: boolean;
  /** The comment's text was written by hand, not taken from the video. */
  hasNote: boolean;
};

/** 72 as "1:12". */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** The player started at a phrase. Vimeo's plays at once, as the click asked for it; Google Drive's only opens there. */
export function playerAt(player: string, at?: number): string {
  if (at === undefined) return player;
  const url = new URL(player);
  if (url.pathname.endsWith('/preview')) {
    url.searchParams.set('t', String(Math.floor(at)));
    return url.href;
  }
  url.searchParams.set('autoplay', '1');
  url.hash = `t=${Math.floor(at)}s`;
  return url.href;
}
