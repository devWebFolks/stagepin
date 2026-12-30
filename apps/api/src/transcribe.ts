import type { Phrase } from '@stagepin/shared/recordings';
import type { Env } from './env';

/**
 * Writes down what is said in a recording, for services that do not do it themselves. The sound
 * goes to Whisper at Groq, which finds out the language. Off unless GROQ_API_KEY is set.
 */

const MODEL = 'whisper-large-v3';
const TIMEOUT_MS = 60_000;
/** From here on Whisper itself doubts that anyone spoke; it then makes up a polite "Thank you". */
const SILENCE = 0.6;

export const transcriberEnabled = (env: Env) => Boolean(env.GROQ_API_KEY);

type Segment = { start: number; text: string; no_speech_prob?: number };

export async function transcribe(env: Env, sound: ArrayBuffer, type: 'audio/webm' | 'audio/mp4'): Promise<Phrase[]> {
  const form = new FormData();
  form.set('file', new Blob([sound], { type }), type === 'audio/mp4' ? 'voice.m4a' : 'voice.webm');
  form.set('model', MODEL);
  form.set('response_format', 'verbose_json');
  form.set('temperature', '0');
  const res = await fetch(`${env.GROQ_API_URL ?? 'https://api.groq.com/openai/v1'}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
    body: form,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Groq did not transcribe: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const { segments = [] } = (await res.json()) as { segments?: Segment[] };
  return intoPhrases(segments.filter((s) => (s.no_speech_prob ?? 0) < SILENCE).map((s) => ({ at: s.start, text: s.text })));
}

/** Lines are cut to fit the screen; longer than this, a phrase ends without a full stop. */
const PHRASE_SECONDS = 14;

/** Joins lines into sentences. */
export function intoPhrases(lines: Phrase[]): Phrase[] {
  const phrases: Phrase[] = [];
  let open: Phrase | null = null;
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const at = Math.round(line.at * 10) / 10;
    if (open && at - open.at < PHRASE_SECONDS) open.text += ` ${text}`;
    else phrases.push((open = { at, text }));
    if (/[.!?…]["»”’)]?$/.test(text)) open = null;
  }
  return phrases;
}
