const EVERY_MS = 15_000;
/** Nobody has touched the page for this long: stop asking until they are back. */
const IDLE_MS = 10 * 60_000;
/** Coming back to a tab fires both `visibilitychange` and `focus`. */
const RETURN_GAP_MS = 1_000;

/**
 * Keeps an open page up to date: calls `refresh` when the person comes back to the tab, and
 * every 15 seconds while it is on screen and in use. One call at a time; failures are
 * silent, because the next call makes up for them. Returns the function that stops it.
 */
export function watchLive(refresh: () => Promise<unknown>): () => void {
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
  const onReturn = () => {
    if (document.hidden) return;
    lastActive = Date.now();
    if (lastActive - lastRun >= RETURN_GAP_MS) run();
  };
  const onActivity = () => {
    const wasIdle = Date.now() - lastActive >= IDLE_MS;
    lastActive = Date.now();
    if (wasIdle) run();
  };
  const timer = setInterval(() => {
    if (Date.now() - lastActive < IDLE_MS) run();
  }, EVERY_MS);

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
