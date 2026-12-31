// Separate bundle (review-record.js), with its own copy of Preact: records the screen and the
// voice, uploads the video and posts it as a comment, and plays such videos in a thread.
// Loaded when Comment mode is on and the team has connected an account for videos.
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Context } from '@stagepin/shared/context';
import { clock, playerAt, RECORDING_MAX_SECONDS, type VideoDTO } from '@stagepin/shared/recordings';
import type { CommentDTO } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';
import { useFocusTrap } from './focus';
import { canSharePage, Sound, type MicState } from './record-sound';
import { Trail } from './record-trail';
import { Upload } from './record-upload';
import { readStored, writeStored } from './storage';
import { currentPageUrl, errorMessage, pinHash } from './util';

export type RecordContext = {
  api: WidgetApi;
  host: HTMLElement;
  /** What the widget shows otherwise: out of the way while recording. */
  app: HTMLElement;
  context: () => Promise<Context | undefined>;
  /** The comment belongs to the page on screen. */
  onPosted: (comment: CommentDTO) => void;
};
export type Recorder = {
  start: (ctx: RecordContext) => void;
  /** Shows a comment's video in `box`, or updates it. */
  show: (box: HTMLElement, video: VideoDTO) => void;
};

const COUNT_MS = 800;
const SETTLE_MS = 250;
const UNDO_MS = 8000;
const TIP_MS = 5000;
/** From here on the time left stands out. */
const LAST_SECONDS = 30;
const LIMIT = `${RECORDING_MAX_SECONDS / 60} minutes`;
// What people chose the last time. The microphone is on unless they have turned it off.
const MIC_KEY = 'stagepin:record-mic';
const PAGE_KEY = 'stagepin:record-page';

// Google Drive and Vimeo take both. avc3 allows the picture to change its size when the window does.
const TYPES = ['video/mp4;codecs=avc3.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'];

type Take = { blob: Blob; url: string; seconds: number; voice: Blob | null; trail: Trail; context: Promise<Context | undefined>; note: string; upload?: Upload };
type Live = { sound: Sound; paused: boolean; time: () => number; toggle: () => void; end: () => Promise<Take> };
type CardState = { phase: 'card'; take: Take; posting: boolean; remark: string | null; error: string | null };
type State =
  | { phase: 'off' }
  /** before: "Record again" was pressed. The recording there is stays until the new one starts. */
  | { phase: 'setup'; sound: Sound; withPage: boolean; before: CardState | null }
  | { phase: 'asking' }
  | { phase: 'count'; left: number; cancel: () => void }
  | { phase: 'live'; live: Live }
  | CardState;

let ctx: RecordContext;
let state: State = { phase: 'off' };
let tip: { text: string; undo?: () => void } | null = null;
let tipTimer: ReturnType<typeof setTimeout> | undefined;
let ticker: ReturnType<typeof setInterval> | undefined;
/** Deleted a moment ago: kept until the offer to undo is gone. */
let deleted: Take | null = null;
let layer: { frame: HTMLElement; ui: HTMLElement } | null = null;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const warn = (e: Event) => e.preventDefault();

function set(next: State) {
  state = next;
  const { phase } = next;
  const busy = phase !== 'off' && phase !== 'asking';
  ctx.host.toggleAttribute('recording', busy);
  // The bar stays in sight under the card.
  ctx.app.style.display = phase === 'count' || phase === 'live' ? 'none' : '';
  ctx.app.inert = busy;
  // Leaving the page would lose the recording: the browser asks first.
  window[phase === 'live' || phase === 'card' ? 'addEventListener' : 'removeEventListener']('beforeunload', warn);
  // The time and the level of the voice move by themselves.
  clearInterval(ticker);
  if (phase === 'setup' || phase === 'live') ticker = setInterval(tick, 100);
  draw();
}

function tick() {
  if (state.phase === 'live' && state.live.time() >= RECORDING_MAX_SECONDS) void finish(`A recording can be up to ${LIMIT}, so it ended there.`);
  else draw();
}

function say(text: string | null, undo?: () => void) {
  clearTimeout(tipTimer);
  if (deleted && !undo) forget();
  tip = text ? { text, ...(undo ? { undo } : {}) } : null;
  if (text) tipTimer = setTimeout(() => say(null), undo ? UNDO_MS : TIP_MS);
  draw();
}

function forget(take = deleted) {
  if (take === deleted) deleted = null;
  take?.upload?.discard();
  if (take) URL.revokeObjectURL(take.url);
}

/** The voice alone, small enough for the API, which has it written down. Null when the browser cannot do that. */
function recordVoice(voice: MediaStream): { recorder: MediaRecorder; done: Promise<Blob | null> } | null {
  try {
    const recorder = new MediaRecorder(voice, { audioBitsPerSecond: 24_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => data.size > 0 && chunks.push(data);
    const done = new Promise<Blob | null>((resolve) => {
      recorder.onstop = () => resolve(chunks.length > 0 ? new Blob(chunks, { type: recorder.mimeType.split(';')[0] || 'audio/webm' }) : null);
      recorder.onerror = () => resolve(null);
    });
    recorder.start(1000);
    return { recorder, done };
  } catch {
    return null;
  }
}

function record(stream: MediaStream, sound: Sound): Live {
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(new MediaStream([...stream.getVideoTracks(), ...sound.tracks]), {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: 2_500_000,
    audioBitsPerSecond: 96_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = ({ data }) => data.size > 0 && chunks.push(data);
  const stopped = new Promise((resolve) => {
    recorder.onstop = resolve;
    // What was recorded until then is kept.
    recorder.onerror = () => void finish('The browser stopped the recording.');
  });

  let banked = 0;
  let paused = false;
  let since = performance.now();
  const time = () => banked + (paused ? 0 : (performance.now() - since) / 1000);
  const context = ctx.context();
  recorder.start(1000);
  sound.begin();
  const voice = recordVoice(sound.voice.stream);
  const recorders = [recorder, ...(voice ? [voice.recorder] : [])];
  const trail = new Trail(ctx.host, layer!.frame, () => (paused ? null : time()), () => void finish('That page does not open while recording, so the recording ended there.'), () => say('Other sites are not recorded. It opened in a new tab.'));
  const live: Live = {
    sound,
    paused: false,
    time,
    toggle: () => {
      if (paused) since = performance.now();
      else banked = time();
      live.paused = paused = !paused;
      for (const r of recorders) {
        if (r.state === 'inactive') continue;
        if (paused) r.pause();
        else r.resume();
      }
      draw();
    },
    end: async () => {
      const seconds = Math.min(time(), RECORDING_MAX_SECONDS);
      trail.stop();
      for (const r of recorders) if (r.state !== 'inactive') r.stop();
      await Promise.race([stopped, wait(3000)]);
      const spoken = await Promise.race([voice?.done ?? null, wait(1000).then(() => null)]);
      sound.close();
      silence(stream);
      const blob = new Blob(chunks, { type: recorder.mimeType.split(';')[0] || 'video/webm' });
      return { blob, url: URL.createObjectURL(blob), seconds, voice: sound.heard ? spoken : null, trail, context, note: '' };
    },
  };
  return live;
}

const silence = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());

/** Asks what should be heard. Whether the microphone works shows here, not after five minutes of talking. */
function start(next: RecordContext) {
  if (state.phase !== 'off' && state.phase !== 'card') return;
  ctx = next;
  if (!layer) {
    const [frame, ui] = [document.createElement('div'), document.createElement('div')];
    ctx.app.parentNode!.append(frame, ui);
    layer = { frame, ui };
  }
  const before = state.phase === 'card' ? state : null;
  say(null);
  const sound = new Sound(draw);
  set({ phase: 'setup', sound, withPage: canSharePage() && readStored('localStorage', PAGE_KEY) !== null, before });
  if (readStored('localStorage', MIC_KEY) === null) void sound.micOn();
}

/** Back to what there was before the setup. */
function giveUp(sound: Sound, before: CardState | null, why: string | null = null) {
  sound.close();
  set(before ?? { phase: 'off' });
  say(why);
}

async function begin({ sound, withPage, before }: Extract<State, { phase: 'setup' }>) {
  set({ phase: 'asking' });
  say('Allow this tab to start recording');
  clearTimeout(tipTimer);
  let stream: MediaStream;
  try {
    const audio = withPage && { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    const wish = { video: { frameRate: 30 }, audio, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' };
    stream = await navigator.mediaDevices.getDisplayMedia(wish);
  } catch {
    return giveUp(sound, before, 'Nothing was recorded. Press Record to try again.');
  }
  sound.addPage(stream);

  let canceled = false;
  const cancel = () => {
    canceled = true;
    silence(stream);
    giveUp(sound, before, 'Recording canceled');
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  };
  const track = stream.getVideoTracks()[0]!;
  // The browser's own "Stop sharing".
  track.onended = () => (state.phase === 'live' ? void finish() : canceled || cancel());
  if (track.readyState === 'ended') return cancel();
  // They wanted it, but the browser's own question has a switch for it too.
  say(withPage && !sound.page ? 'The page sound was not shared' : null);
  window.addEventListener('keydown', onKey, true);
  for (let left = 3; left >= 0 && !canceled; left--) {
    set({ phase: 'count', left, cancel });
    // With nothing left to count, the shared picture still has to catch up, or the video opens with the number.
    await wait(left > 0 ? COUNT_MS : SETTLE_MS);
  }
  window.removeEventListener('keydown', onKey, true);
  if (canceled) return;
  if (before) {
    before.take.trail.close();
    forget(before.take);
  }
  try {
    set({ phase: 'live', live: record(stream, sound) });
  } catch (err) {
    console.warn('[stagepin] recording failed', err);
    silence(stream);
    sound.close();
    set({ phase: 'off' });
    say('This browser could not record. Leave a comment instead.');
  }
}

let ending = false;
/** Ends the recording and shows it before it is posted. */
async function finish(remark: string | null = null, drop = false) {
  if (state.phase !== 'live' || ending) return;
  ending = true;
  const take = await state.live.end().finally(() => (ending = false));
  if (take.blob.size === 0) {
    take.trail.close();
    set({ phase: 'off' });
    say('Nothing was recorded. Press Record to try again.');
  } else if (drop) remove(take, 'Recording canceled');
  else card(take, remark);
}

function card(take: Take, remark: string | null = null) {
  take.upload ??= new Upload(ctx.api, take.blob, take.seconds, take.voice, draw);
  set({ phase: 'card', take, posting: false, remark, error: null });
}

function remove(take: Take, text: string) {
  take.trail.close();
  set({ phase: 'off' });
  deleted = take;
  say(text, () => {
    deleted = null;
    say(null);
    card(take);
  });
}

async function post() {
  if (state.phase !== 'card' || state.posting) return;
  const { take } = state;
  const { trail } = take;
  set({ ...state, posting: true, error: null });
  try {
    const recordingId = await take.upload!.done;
    const { comment } = await ctx.api.createComment({
      pageUrl: trail.pageUrl,
      anchor: trail.anchor,
      context: await take.context,
      body: take.note.trim(),
      recordingId,
      moments: trail.moments,
    });
    trail.close();
    URL.revokeObjectURL(take.url);
    set({ phase: 'off' });
    if (currentPageUrl() === trail.pageUrl) ctx.onPosted(comment);
    // A single-page site has moved on meanwhile: the comment is where it began.
    else location.assign(trail.pageUrl + pinHash(comment.number));
  } catch (err) {
    // The upload says itself what went wrong.
    if (state.phase === 'card') set({ ...state, posting: false, error: take.upload!.failed ? null : errorMessage(err, 'Could not post. Try again.') });
  }
}

// ---- what is on screen ----

const CSS = `
.rec-page { position: fixed; top: 0; left: 0; width: 100%; height: calc(100% - var(--bar)); border: 0; background: #fff; }
.rec-live { display: flex; align-items: center; gap: 8px; padding: 0 8px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rec-dot { width: 10px; height: 10px; border-radius: 50%; background: #d92d20; animation: rec-pulse 1.4s infinite; }
.paused .rec-dot { background: #9ca3af; animation: none; }
@keyframes rec-pulse { 50% { opacity: 0.35; } }
.rec-last { color: var(--danger); }
.rec-mic { display: flex; align-items: center; gap: 2px; height: 16px; }
.rec-mic i { width: 3px; height: 100%; border-radius: 2px; background: #16a34a; transform: scaleY(0.2); transition: transform 0.1s; }
.rec-off, .rec-off.bar-btn { color: var(--warn); }
.rec-setup { position: fixed; bottom: calc(var(--bar) + 10px); width: 296px; max-width: calc(100vw - 16px); padding: 8px; border-radius: 12px; background: var(--surface); box-shadow: 0 8px 32px rgba(0, 0, 0, 0.24); }
.rec-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 6px 8px; border: 0; border-radius: 8px; background: none; font-weight: 500; text-align: left; }
.rec-row:hover:not(:disabled) { background: #f3f4f6; }
.rec-row:disabled { cursor: default; }
.rec-row > svg, .rec-row .rec-mic { flex: none; }
.rec-row > span:first-of-type { flex: 1; }
.rec-row small { display: block; font-size: 12px; font-weight: 400; }
[aria-checked="false"] > .track { background: #6b7280; }
[aria-checked="false"] > .track > .thumb { right: 16px; }
:disabled > .track { opacity: 0.4; }
.rec-go { display: flex; align-items: center; gap: 12px; margin-top: 8px; padding-right: 8px; font-size: 12px; color: var(--muted); }
.rec-go .btn { flex: 1; min-height: 40px; font-size: 14px; font-weight: 600; }
.rec-mid { display: flex; align-items: center; gap: 4px; }
.bar-btn.rec-done, .bar-btn.rec-done:hover { background: #d92d20; color: #fff; padding: 0 16px; font-weight: 600; }
.bar-btn.rec-done:hover { background: #b42318; }
.rec-count { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(17, 24, 39, 0.35); }
.rec-count b { display: flex; align-items: center; justify-content: center; width: 120px; height: 120px; border-radius: 60px 60px 60px 8px; background: var(--brand); color: #fff; font-size: 60px; font-weight: 700; }
.rec-tip { position: fixed; bottom: calc(var(--bar) + 12px); left: 0; right: 0; width: max-content; max-width: calc(100vw - 24px); margin: 0 auto; display: flex; gap: 12px; align-items: center; padding: 10px 14px; border-radius: 8px; background: var(--ink); color: #fff; font-weight: 500; }
.rec-tip button { padding: 2px; border: 0; background: none; color: #9cc2ff; font-weight: 600; }
.rec-scrim { position: fixed; inset: 0; display: flex; align-items: flex-end; justify-content: center; padding: 12px 12px calc(var(--bar) + 12px); background: rgba(17, 24, 39, 0.35); }
.rec-card { width: min(400px, 100%); max-height: 100%; overflow-y: auto; padding: 10px; border-radius: 14px; background: var(--surface); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.3); }
.rec-card:focus { outline: none; }
.rec-card video { display: block; width: 100%; aspect-ratio: 16 / 9; max-height: 45vh; border-radius: 8px; background: #111827; }
.rec-remark { margin: 0 0 8px; padding: 0 4px; font-size: 13px; }
.rec-card .write { display: flex; align-items: flex-end; margin-top: 8px; padding-bottom: 3px; }
.rec-card .write textarea { flex: 1; min-height: 34px; field-sizing: content; }
.rec-card .write .send { margin-top: 0; }
.rec-foot { display: flex; align-items: center; gap: 4px; margin-top: 6px; font-size: 12px; }
.rec-foot span { margin-left: auto; padding: 0 4px; color: var(--muted); font-variant-numeric: tabular-nums; }
.rec-foot .error { margin-top: 0; color: var(--danger); }
.rec-video { display: block; width: 100%; aspect-ratio: 16 / 9; margin: 6px 0; border: 0; border-radius: 8px; background: #111827; }
div.rec-video { display: flex; align-items: center; justify-content: center; gap: 8px; background: #f3f4f6; color: var(--muted); font-size: 12px; }
.rec-lines { margin: 0 -6px; padding: 0; list-style: none; }
.rec-lines button { display: flex; gap: 8px; width: 100%; padding: 4px 6px; border: 0; border-radius: 6px; background: none; text-align: left; overflow-wrap: anywhere; }
.rec-lines button:hover:not(:disabled) { background: #f3f4f6; }
.rec-lines span { flex: none; width: 32px; color: var(--accent); font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: reduce) { .rec-dot { animation: none; } .rec-mic i { transition: none; } }
`;

function draw() {
  if (!layer) return;
  render(
    <>
      <style>{CSS}</style>
      {state.phase === 'setup' && <Setup {...state} />}
      {state.phase === 'count' && state.left > 0 && (
        <div class="rec-count" role="status">
          <b>{state.left}</b>
        </div>
      )}
      {state.phase === 'live' && <Bar live={state.live} />}
      {state.phase === 'card' && <Card key={state.take.url} {...state} />}
      {tip && (
        <div class="rec-tip" role="status">
          {tip.text}
          {tip.undo && (
            <button type="button" onClick={tip.undo}>
              Undo
            </button>
          )}
        </div>
      )}
    </>,
    layer.ui,
  );
}

const MIC = 'M12 19v3M19 10v2a7 7 0 0 1-14 0v-2M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z';
const SPEAKER = 'M11 5L6.5 8.5H3v7h3.5L11 19zM16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8';
const Icon = ({ path, on }: { path: string; on: boolean }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={path + (on ? '' : 'M3 3l18 18')} />
  </svg>
);
const Level = ({ sound }: { sound: Sound }) => (
  <span class="rec-mic" aria-hidden="true">
    {[0.5, 0.8, 1, 0.8, 0.5].map((share, i) => (
      <i key={i} style={{ transform: `scaleY(${Math.max(0.2, sound.level() * share)})` }} />
    ))}
  </span>
);
const Track = () => (
  <span class="track" aria-hidden="true">
    <span class="thumb" />
  </span>
);
/** Why nobody is heard, and what to do about it. */
const MIC_TROUBLE: Partial<Record<MicState, string>> = {
  asking: 'Allow it in the browser',
  denied: 'Blocked. Allow it next to the address bar.',
  missing: 'No microphone found',
  forbidden: 'This site does not allow microphones',
};

const isOn = (sound: Sound) => sound.mic === 'on' || sound.mic === 'asking';

function Setup(setup: Extract<State, { phase: 'setup' }>) {
  const { sound, withPage, before } = setup;
  const ref = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const close = () => giveUp(sound, before);
  useFocusTrap(ref, { initial: false, onEscape: close });
  useEffect(() => go.current?.focus({ preventScroll: true }), []);
  // Above the button that has opened it.
  const left = ctx.app.querySelector('.record')?.getBoundingClientRect().left ?? 8;
  const trouble = MIC_TROUBLE[sound.mic];
  return (
    <>
      <div class="menu-catch" onClick={close} />
      <div ref={ref} class="rec-setup" role="dialog" aria-modal="true" aria-label="New recording" tabIndex={-1} style={{ left: `${Math.max(8, Math.min(left, innerWidth - 304))}px` }}>
        <button
          type="button"
          class="rec-row"
          role="switch"
          aria-checked={isOn(sound)}
          aria-label="Microphone"
          aria-describedby="rec-trouble"
          disabled={sound.mic === 'forbidden'}
          onClick={() => {
            const off = isOn(sound);
            writeStored('localStorage', MIC_KEY, off ? 'off' : null);
            if (off) sound.micOff(false);
            else void sound.micOn();
          }}
        >
          <Icon path={MIC} on={isOn(sound)} />
          <span>
            Microphone
            <small id="rec-trouble" class={sound.mic === 'asking' ? 'muted' : 'rec-off'} role="status">
              {trouble}
            </small>
          </span>
          {sound.mic === 'on' && <Level sound={sound} />}
          <Track />
        </button>
        {canSharePage() && (
          <button
            type="button"
            class="rec-row"
            role="switch"
            aria-checked={withPage}
            onClick={() => {
              writeStored('localStorage', PAGE_KEY, withPage ? null : 'on');
              set({ ...setup, withPage: !withPage });
            }}
          >
            <Icon path={SPEAKER} on={withPage} />
            <span>Page sound</span>
            <Track />
          </button>
        )}
        <div class="rec-go">
          <button ref={go} type="button" class="btn primary" onClick={() => void begin(setup)}>
            Start recording
          </button>
          <span>Up to {LIMIT}</span>
        </div>
      </div>
    </>
  );
}

function Bar({ live }: { live: Live }) {
  const { paused, sound } = live;
  const { mic, page } = sound;
  const left = Math.max(0, Math.ceil(RECORDING_MAX_SECONDS - live.time()));
  const last = left <= LAST_SECONDS;
  const micLabel = mic === 'forbidden' ? MIC_TROUBLE.forbidden : `Turn the microphone ${mic === 'on' ? 'off' : 'on'}`;
  const pageLabel = `Turn the page sound ${page?.enabled ? 'off' : 'on'}`;
  return (
    <div class={`toolbar bar${paused ? ' paused' : ''}`} role="toolbar" aria-label="Recording">
      <div class="side start rec-live">
        <span class="rec-dot" />
        <span class={last ? 'rec-last' : ''}>{clock(left)} left</span>
        <button
          type="button"
          class={`bar-btn${mic === 'on' ? '' : ' rec-off'}`}
          aria-label={micLabel}
          title={micLabel}
          disabled={mic === 'forbidden'}
          onClick={() => {
            if (mic === 'on') sound.micOff(true);
            else void sound.micOn().then(() => sound.mic !== 'on' && say(MIC_TROUBLE[sound.mic] ?? null));
          }}
        >
          <Icon path={MIC} on={mic === 'on'} />
          {mic === 'on' ? <Level sound={sound} /> : 'Microphone is off'}
        </button>
        {page && (
          <button
            type="button"
            class="bar-btn"
            aria-label={pageLabel}
            title={pageLabel}
            onClick={() => {
              page.enabled = !page.enabled;
              draw();
            }}
          >
            <Icon path={SPEAKER} on={page.enabled} />
          </button>
        )}
        <span class="visually-hidden" role="status">
          {paused ? 'Recording paused' : last ? `${LAST_SECONDS} seconds left` : 'Recording'}
        </span>
      </div>
      <div class="rec-mid">
        <button type="button" class="bar-btn" onClick={live.toggle}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" class="bar-btn rec-done" onClick={() => void finish()}>
          Done
        </button>
      </div>
      <div class="side end">
        <button type="button" class="bar-btn" onClick={() => void finish(null, true)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Browsers write a recording without its length; going to the far end makes them find it. */
function findLength(video: HTMLVideoElement) {
  if (video.duration !== Infinity) return;
  video.addEventListener('seeked', () => (video.currentTime = 0), { once: true });
  video.currentTime = 1e7;
}

function Card({ take, posting, remark, error }: CardState) {
  const ref = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState(take.note);
  useFocusTrap(ref);
  const upload = take.upload!;
  const wrong = error ?? upload.failed;
  return (
    <div class="rec-scrim">
      <div ref={ref} class="rec-card" role="dialog" aria-modal="true" aria-label="New video comment" tabIndex={-1}>
        {remark && <p class="rec-remark">{remark}</p>}
        <video src={take.url} controls playsInline aria-label="Your recording" onLoadedMetadata={(e) => findLength(e.currentTarget)} />
        <form
          class="write"
          onSubmit={(e) => {
            e.preventDefault();
            void post();
          }}
        >
          <textarea
            rows={1}
            maxLength={5000}
            aria-label="Note"
            placeholder="Add a note (optional)"
            value={note}
            onInput={(e) => setNote((take.note = e.currentTarget.value))}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
              e.preventDefault();
              void post();
            }}
          />
          <button type="submit" class="send" aria-label="Post" title="Post (Enter)" aria-busy={posting} disabled={posting || !!upload.failed}>
            {posting ? (
              <span class="spinner" />
            ) : (
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                <path d="M8 12.5v-9M4 7l4-4 4 4" />
              </svg>
            )}
          </button>
        </form>
        <div class="rec-foot">
          {!posting && (
            <>
              <button type="button" class="bar-btn" onClick={() => start(ctx)}>
                Record again
              </button>
              <button type="button" class="bar-btn" onClick={() => remove(take, 'Recording deleted')}>
                Delete
              </button>
            </>
          )}
          <span class={wrong ? 'error' : ''} role={wrong ? 'alert' : 'status'}>
            {wrong ?? (upload.sent < 1 ? `Uploading ${Math.floor(upload.sent * 100)}%` : posting ? 'Posting…' : 'Uploaded')}
          </span>
          {upload.failed && (
            <button type="button" class="bar-btn" onClick={() => upload.retry()}>
              Retry
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** A comment's video, and what was said in it: a click on a phrase plays that moment. */
function Player({ video }: { video: VideoDTO }) {
  // The count makes a second click on the same phrase play it again.
  const [from, setFrom] = useState<{ at: number; click: number } | null>(null);
  const { player, seconds, state: at, transcript, transcribing } = video;
  useEffect(() => setFrom(null), [player]);
  return (
    <>
      <style>{CSS}</style>
      {player ? (
        <iframe
          key={from?.click ?? 0}
          class="rec-video"
          src={playerAt(player, from?.at)}
          title={`Screen recording, ${clock(seconds)}`}
          allow="autoplay; fullscreen; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <div class="rec-video" role="status">
          {at === 'failed' ? (
            'The video is not available'
          ) : (
            <>
              <span class="spinner" />
              Preparing the video, {clock(seconds)}
            </>
          )}
        </div>
      )}
      {transcribing && at !== 'failed' && <p class="muted small">The transcript will show up here in a few minutes.</p>}
      {transcript && (
        <ol class="rec-lines">
          {transcript.map((phrase) => (
            <li key={phrase.at}>
              <button type="button" disabled={!player} onClick={() => setFrom({ at: phrase.at, click: (from?.click ?? 0) + 1 })}>
                <span>{clock(phrase.at)}</span>
                {phrase.text}
              </button>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

const recorder: Recorder = {
  start,
  show: (box, video) => render(<Player video={video} />, box),
};

(window as unknown as { __stagepinRecord?: Recorder }).__stagepinRecord = recorder;
