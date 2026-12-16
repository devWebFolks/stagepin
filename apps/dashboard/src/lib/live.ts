import { useEffect, useRef } from 'react';
import { watchLive } from '@stagepin/shared/live';
import { writeCount } from '../api';

/**
 * Reloads data in the background while the page is open, see watchLive. `load` returns how
 * to show what it got; an answer that overlapped a change made here is dropped, because it
 * may be older than that change.
 */
export function useLive(load: () => Promise<() => void>, on = true): void {
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const stop = watchLive(async () => {
      const before = writeCount();
      const apply = await latest.current();
      if (alive && writeCount() === before) apply();
    });
    return () => {
      alive = false;
      stop();
    };
  }, [on]);
}
