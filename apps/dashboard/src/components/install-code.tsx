import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheckIcon, InfoIcon, Loader2Icon } from 'lucide-react';
import { RETURN_GAP_MS } from '@stagepin/shared/live';
import { siteAddress, type InstallCheckResponse, type ProjectDTO } from '@stagepin/shared/schemas';
import { api, WIDGET_URL } from '../api';
import { CopyButton } from '@/components/copy-button';
import { errorText } from '@/lib/errors';
import { isInstalled, siteUrl } from '@/lib/install';
import { cn } from '@/lib/utils';

// The code and the check that it is there, the same in the "Add a site" popup, in
// Installation and in the first steps of a new site.

export const INSTALL_TEXT = 'Insert this code in the <HEAD> tag of each page where you want the widget to appear.';

export function SnippetField({ site }: { site: ProjectDTO }) {
  const snippet = `<script defer src="${WIDGET_URL}" data-project="${site.publicKey}"></script>`;
  return (
    <div className="relative rounded-lg border bg-muted/50">
      <pre data-testid="snippet" className="overflow-x-auto p-3.5 pr-24 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
        <code>{snippet}</code>
      </pre>
      <div className="absolute top-2.5 right-2.5">
        <CopyButton text={snippet} label="Copy" />
      </div>
    </div>
  );
}

export type InstallCheck = { state: 'idle' } | { state: 'checking' } | { state: 'found' } | { state: 'missing'; host: string; reason: string };

async function look(site: ProjectDTO, host: string): Promise<InstallCheck> {
  try {
    const result = await api<InstallCheckResponse>('POST', `/projects/${site.id}/install-check`, { url: siteAddress(host, site.origins) });
    return result.installed ? { state: 'found' } : { state: 'missing', host, reason: result.reason ?? 'The code is not on that page yet.' };
  } catch (err) {
    return { state: 'missing', host, reason: errorText(err, 'The check did not finish. Try again.') };
  }
}

/**
 * Looks for the code on every address of the site. With `watch` it also looks on opening and
 * on coming back to the tab, and then reports only good news.
 */
export function useInstallCheck(site: ProjectDTO, { watch = false, onFound }: { watch?: boolean; onFound?: () => void } = {}) {
  const [check, setCheck] = useState<InstallCheck>({ state: 'idle' });
  // Only the newest check that was asked for speaks; an older one that answers late is ignored.
  const latest = useRef(0);
  const hosts = site.allowedHosts.join(' ');

  const run = async (quiet = false) => {
    const n = quiet ? latest.current : ++latest.current;
    if (!quiet) setCheck({ state: 'checking' });
    const results = await Promise.all(site.allowedHosts.map((host) => look(site, host)));
    const next = results.find((r) => r.state === 'missing') ?? { state: 'found' as const };
    if (quiet ? next.state !== 'found' : n !== latest.current) return;
    setCheck(next);
    if (next.state === 'found') onFound?.();
  };

  // What was found is about the addresses of that moment.
  useEffect(() => {
    latest.current++;
    setCheck({ state: 'idle' });
    if (!watch) return;
    let lookedAt = Date.now();
    void run(true);
    const onFocus = () => {
      if (Date.now() - lookedAt < RETURN_GAP_MS) return;
      lookedAt = Date.now();
      void run(true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.id, hosts, watch]);

  return { check, run: () => void run() };
}

/** What the check says, with room for its button. */
export function InstallCheckStatus({ site, check, action }: { site: ProjectDTO; check: InstallCheck; action?: ReactNode }) {
  const hosts = site.allowedHosts;
  const where = hosts.length === 1 ? hosts[0] : `all ${hosts.length} addresses`;
  const good = check.state === 'found';
  const bad = check.state === 'missing';

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-lg border p-3.5 text-sm',
        good && 'border-success/30 bg-success/10',
        bad && 'border-destructive/30 bg-destructive/5',
      )}
    >
      <div role="status" className="flex min-w-56 flex-1 items-start gap-3 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0">
        {check.state === 'checking' ? (
          <>
            <Loader2Icon className="animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
            <span className="min-w-0 break-words">Looking for the code on {where}…</span>
          </>
        ) : check.state === 'found' ? (
          <>
            <CircleCheckIcon className="text-success" aria-hidden="true" />
            <span className="min-w-0 break-words">
              <span className="font-medium">The code is on {where}.</span> You can leave comments there now.
            </span>
          </>
        ) : check.state === 'missing' ? (
          <>
            <InfoIcon className="text-destructive" aria-hidden="true" />
            <span className="min-w-0 break-words">
              <span className="font-medium">{hosts.length === 1 ? 'Not found yet.' : `Not found on ${check.host} yet.`}</span> {check.reason}{' '}
              {/* A page our server cannot read, behind a password for example: the widget reports when it starts there. */}
              Already added it?{' '}
              <a className="text-foreground underline underline-offset-4" href={siteUrl(site, check.host)} target="_blank" rel="noreferrer">
                Open the site
              </a>{' '}
              and the widget will report in.
            </span>
          </>
        ) : (
          <>
            <InfoIcon className="text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">
              {isInstalled(site) ? 'Changed something on the site? Check that the code is still there.' : 'Once the site is published, check that the code is there.'}
            </span>
          </>
        )}
      </div>
      {action}
    </div>
  );
}
