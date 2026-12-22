import { useEffect, useRef } from 'react';
import { REFRESH_MS, watchLive } from '@stagepin/shared/live';
import { writeCount } from '../api';

/**
 * Reloads data in the background while the page is open, see watchLive. `load` returns how
 * to show what it got; an answer that overlapped a change made here is dropped, because it
 * may be older than that change. `every` is how often, in ms.
 */
export function useLive(load: () => Promise<() => void>, on = true, every = REFRESH_MS): void {
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const stop = watchLive(async () => {
      const before = writeCount();
      const apply = await latest.current();
      if (alive && writeCount() === before) apply();
    }, every);
    return () => {
      alive = false;
      stop();
    };
  }, [on, every]);
}
