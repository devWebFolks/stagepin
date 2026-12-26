import { useEffect, useRef, type ReactNode } from 'react';
import { CircleCheckIcon, DownloadIcon, ExternalLinkIcon, InfoIcon, PuzzleIcon } from 'lucide-react';
import type { ProjectDTO, ProjectResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { CopyButton } from '@/components/copy-button';
import { buttonVariants } from '@/components/ui/button';
import { canUseExtension, EXTENSION_ZIP, EXTENSIONS_PAGE, useHasExtension } from '@/lib/extension';
import { isInstalled, siteUrl } from '@/lib/install';
import { cn } from '@/lib/utils';

// Adding the Chrome extension and turning it on for a site, the same in the "Add a site"
// popup, in Installation and in the first steps of a new site.

export const EXTENSION_TEXT = 'Comment without touching the site’s code. Only teammates who have the extension see the comments on the site.';

function Item({ n, children }: { n: number; children: ReactNode }) {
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

const Name = ({ children }: { children: ReactNode }) => <strong className="font-medium text-foreground">{children}</strong>;

type Props = {
  site: ProjectDTO;
  onChange: (site: ProjectDTO) => void;
  /** Next to another main action: no solid button here. */
  quiet?: boolean;
};

/** First how to get the extension; once it is in this browser, how to turn it on for the site. */
export function ExtensionSetup({ site, onChange, quiet = false }: Props) {
  const here = useHasExtension();
  const running = isInstalled(site);
  const host = site.allowedHosts[0];
  const variant = quiet || running ? 'outline' : 'default';
  const latest = useRef(onChange);
  latest.current = onChange;

  // People turn it on in another tab and come back: the answer should be here by then.
  useEffect(() => {
    if (running) return;
    const onReturn = () => {
      if (document.hidden) return;
      api<ProjectResponse>('GET', `/projects/${site.id}`)
        .then((d) => isInstalled(d.project) && latest.current(d.project))
        .catch(() => undefined); // the page also asks on its own from time to time
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [running, site.id]);

  if (!canUseExtension) {
    return (
      <p className="flex items-start gap-3 rounded-lg border p-3.5 text-sm">
        <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        The extension works in Chrome on a computer. Open this page there to add it.
      </p>
    );
  }
  if (!here) {
    return (
      <ol className="flex flex-col gap-4 text-sm" aria-label="Add the extension to Chrome">
        <Item n={1}>
          <span>Download the extension and unzip it. Keep the folder: Chrome runs the extension from there.</span>
          <a href={EXTENSION_ZIP} download className={cn(buttonVariants({ variant }))}>
            <DownloadIcon data-icon="inline-start" />
            Download extension
          </a>
        </Item>
        <Item n={2}>
          <span>
            Open this address in a new tab and turn on <Name>Developer mode</Name> in the top right corner.
          </span>
          <span className="flex items-center gap-2 rounded-lg border bg-muted/50 py-1 pr-1 pl-3">
            <code className="font-mono text-xs">{EXTENSIONS_PAGE}</code>
            <CopyButton text={EXTENSIONS_PAGE} label="Copy address" />
          </span>
        </Item>
        <Item n={3}>
          <span>
            Click <Name>Load unpacked</Name>, choose the unzipped folder and come back here.
          </span>
        </Item>
      </ol>
    );
  }
  return (
    <div className="flex flex-col gap-4 text-sm">
      <p role="status" className="flex items-start gap-3 rounded-lg border border-success/30 bg-success/10 p-3.5">
        <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
        {running ? 'The extension is in this browser.' : 'The extension is in this browser. Now turn it on for the site.'}
      </p>
      {host && (
        <ol className="flex flex-col gap-4" aria-label="Turn on comments on the site">
          <Item n={1}>
            <span>Open the site.</span>
            <a href={siteUrl(site)} target="_blank" rel="noopener" className={cn(buttonVariants({ variant }))}>
              Open {host}
              <ExternalLinkIcon data-icon="inline-end" />
            </a>
          </Item>
          <Item n={2}>
            <span>
              Click <PuzzleIcon className="mx-0.5 inline size-4 align-text-bottom" aria-hidden="true" /> <Name>Extensions</Name> in Chrome’s toolbar, then{' '}
              <Name>Stagepin</Name>.
            </span>
          </Item>
          <Item n={3}>
            <span>
              Click <Name>Turn on comments</Name> and allow access to the site.
            </span>
          </Item>
        </ol>
      )}
    </div>
  );
}
