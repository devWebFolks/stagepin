import type { ComponentProps, MouseEvent } from 'react';
import { href, navigate } from '../router';

/** A link inside the dashboard. A plain click stays in the app; Cmd, Ctrl or middle click opens a tab as usual. */
export function AppLink({ to, onClick, ...props }: Omit<ComponentProps<'a'>, 'href'> & { to: string }) {
  return (
    <a
      {...props}
      href={href(to)}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}
