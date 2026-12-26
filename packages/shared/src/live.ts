export const REFRESH_MS = 15_000;
/** Nobody has touched the page for this long: ask less often… */
const QUIET_MS = 60_000;
const QUIET_EVERY_MS = 30_000;
/** …and less still… */
const AWAY_MS = 3 * 60_000;
const AWAY_EVERY_MS = 60_000;
/** …and not at all until they are back. */
const IDLE_MS = 10 * 60_000;
/**
 * Coming back to a tab brings it up to date, unless that was done this recently: people go back
 * and forth between two tabs all the time. It also fires both `visibilitychange` and `focus`.
 */
export const RETURN_GAP_MS = 15_000;
/** How often to look at the clock. No request by itself. */
const TICK_MS = 5_000;

/**
 * Keeps an open page up to date: calls `refresh` when the person comes back to a tab that is
 * no longer fresh, and
 * every `every` ms while it is on screen and in use. The longer nobody touches the page, the
 * longer the pauses; the first touch after that catches up at once. One call at a time;
 * failures are silent, because the next call makes up for them. Returns the function that stops it.
 */
export function watchLive(refresh: () => Promise<unknown>, every = REFRESH_MS): () => void {
  let running = false;
  let lastRun = Date.now();
  let lastActive = Date.now();

  const run = () => {
    if (running || document.hidden) return;
    running = true;
    lastRun = Date.now();
    refresh()
      .catch(() => undefined)
      .finally(() => {
        running = false;
      });
  };
  /** Timers may fire a little early, hence the slack. */
  const due = (gap: number) => Date.now() - lastRun >= gap - TICK_MS / 10;
  const onReturn = () => {
    if (document.hidden) return;
    lastActive = Date.now();
    if (lastActive - lastRun >= RETURN_GAP_MS) run();
  };
  const onActivity = () => {
    lastActive = Date.now();
    if (due(every)) run();
  };
  const timer = setInterval(() => {
    const untouched = Date.now() - lastActive;
    if (untouched >= IDLE_MS) return;
    const pause = untouched >= AWAY_MS ? AWAY_EVERY_MS : untouched >= QUIET_MS ? QUIET_EVERY_MS : 0;
    if (due(Math.max(every, pause))) run();
  }, TICK_MS);

  const passive: AddEventListenerOptions = { passive: true, capture: true };
  const activity = ['pointermove', 'pointerdown', 'keydown', 'scroll'] as const;
  document.addEventListener('visibilitychange', onReturn);
  window.addEventListener('focus', onReturn);
  for (const type of activity) window.addEventListener(type, onActivity, passive);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onReturn);
    window.removeEventListener('focus', onReturn);
    for (const type of activity) window.removeEventListener(type, onActivity, passive);
  };
}
