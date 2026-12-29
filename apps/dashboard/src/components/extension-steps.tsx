import type { ReactNode } from 'react';
import { ExternalLinkIcon } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { Button } from '@/components/ui/button';
import { askExtension, EXTENSIONS_PAGE, listens, useExtensionVersion } from '@/lib/extension';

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

const openExtensions = () => void askExtension('open-extensions');

/** Chrome's page of extensions: a button where the extension can open it, else the address to copy, as Chrome blocks links to it. */
export function ExtensionsPage() {
  if (listens(useExtensionVersion())) {
    return (
      <Button variant="outline" onClick={openExtensions}>
        Open {EXTENSIONS_PAGE}
        <ExternalLinkIcon data-icon="inline-end" />
      </Button>
    );
  }
  return (
    <span className="flex max-w-full flex-wrap items-center gap-2 rounded-lg border bg-muted/50 py-1 pr-1 pl-3">
      <code className="font-mono text-xs">{EXTENSIONS_PAGE}</code>
      <CopyButton text={EXTENSIONS_PAGE} label="Copy address" />
    </span>
  );
}

/** The same inside a sentence: plain text where nothing can open it. */
export function ExtensionsPageLink() {
  if (!listens(useExtensionVersion())) return EXTENSIONS_PAGE;
  return (
    <Button variant="link" className="h-auto p-0" onClick={openExtensions}>
      {EXTENSIONS_PAGE}
    </Button>
  );
}
