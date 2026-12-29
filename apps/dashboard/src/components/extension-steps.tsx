import type { ReactNode } from 'react';
import { CopyButton } from '@/components/copy-button';
import { EXTENSIONS_PAGE } from '@/lib/extension';

// Parts of the instructions for adding and updating the Chrome extension.

export function Item({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className="flex size-6 flex-none items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground tabular-nums"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5 pt-0.5">{children}</div>
    </li>
  );
}

export const Name = ({ children }: { children: ReactNode }) => <strong className="font-medium text-foreground">{children}</strong>;

/** Chrome does not open this address from a link. */
export const ExtensionsPage = () => (
  <span className="flex items-center gap-2 rounded-lg border bg-muted/50 py-1 pr-1 pl-3">
    <code className="font-mono text-xs">{EXTENSIONS_PAGE}</code>
    <CopyButton text={EXTENSIONS_PAGE} label="Copy address" />
  </span>
);
