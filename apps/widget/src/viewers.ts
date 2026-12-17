import { useEffect, useState } from 'preact/hooks';
import type { ViewerDTO } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';

/** Keep well under the API's "online" window, see apps/api/src/viewers.ts. */
const EVERY_MS = 30_000;

/** Kept across a remount (a new path or round), so the avatars do not blink. */
let last: ViewerDTO[] = [];

/** For a change of identity: the list marks who "you" are. */
export function forgetViewers(): void {
  last = [];
}

/** Reports this person as here while the tab is visible, and returns everyone who has been. */
export function useViewers(api: WidgetApi, report = true): ViewerDTO[] {
  const [viewers, setViewers] = useState(last);
  useEffect(() => {
    if (!report) return;
    let alive = true;
    const send = () => {
      if (document.visibilityState !== 'visible') return;
      api
        .viewers()
        .then((res) => {
          if (!alive) return;
          last = res.viewers;
          setViewers(last);
        })
        .catch(() => undefined); // the avatars are a nicety: keep the last known ones
    };
    send();
    const timer = setInterval(send, EVERY_MS);
    document.addEventListener('visibilitychange', send);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', send);
    };
  }, []);
  return viewers;
}
