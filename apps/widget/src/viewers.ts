import { useEffect, useState } from 'preact/hooks';
import { watchLive } from '@stagepin/shared/live';
import type { ViewerDTO } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';

/** Keep well under the API's "online" window, see apps/api/src/viewers.ts. */
const EVERY_MS = 60_000;

/** Kept across a remount (a new path or round), so the avatars do not blink. */
let last: ViewerDTO[] = [];

/** For a change of identity: the list marks who "you" are. */
export function forgetViewers(): void {
  last = [];
}

/** Reports this person as here while the tab is visible and in use, and returns everyone who has been. */
export function useViewers(api: WidgetApi, report = true): ViewerDTO[] {
  const [viewers, setViewers] = useState(last);
  useEffect(() => {
    if (!report) return;
    let alive = true;
    const send = async () => {
      const res = await api.viewers();
      if (!alive) return;
      last = res.viewers;
      setViewers(last);
    };
    // The avatars are a nicety: after a failure the last known ones stay. A page opened in
    // the background reports once someone looks at it.
    if (document.visibilityState === 'visible') send().catch(() => undefined);
    const stop = watchLive(send, EVERY_MS);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return viewers;
}
