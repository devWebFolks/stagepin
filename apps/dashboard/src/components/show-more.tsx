import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/** How many items a long list draws at a time. */
const CHUNK = 100;

/**
 * Draws a long list in parts: the first `limit` items, and more as the end comes close.
 * Another `key` is another list, which starts from its first part. `more` goes after the
 * list, outside of anything that scrolls by itself.
 */
export function useChunks(total: number, key: string): { limit: number; more: ReactNode } {
  const [shown, setShown] = useState({ key, limit: CHUNK });
  const limit = shown.key === key ? shown.limit : CHUNK;
  // The key makes a new one for each part, so that it looks again whether the end is still close.
  const more = limit < total && <ShowMore key={`${key} ${limit}`} onShow={() => setShown({ key, limit: limit + CHUNK })} />;
  return { limit, more };
}

function ShowMore({ onShow }: { onShow: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onShow);
  latest.current = onShow;
  useEffect(() => {
    if (!ref.current) return;
    // On a busy page one call can bring both "not yet" and "now".
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && latest.current(), { rootMargin: '800px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="flex justify-center py-2">
      <Button variant="outline" onClick={onShow}>
        Show more
      </Button>
    </div>
  );
}
