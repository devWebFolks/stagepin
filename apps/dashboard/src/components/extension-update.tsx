import { useEffect, useRef, useState } from 'react';
import { CircleArrowUpIcon, DownloadIcon, Loader2Icon, RotateCwIcon } from 'lucide-react';
import { toast } from 'sonner';
import { ExtensionsPage, ExtensionsPageLink, Item, Name } from '@/components/extension-steps';
import { ErrorText } from '@/components/page';
import { Button, buttonVariants } from '@/components/ui/button';
import { askExtension, EXTENSION_ZIP, isOlder, useExtensionVersion } from '@/lib/extension';
import { canUpdateFolder, UpdateError, updateFolder } from '@/lib/extension-update';
import { cn } from '@/lib/utils';

/** How long the extension may take to come back before people are asked to reload it themselves. */
const RESTART_MS = 6000;

type State = 'idle' | 'updating' | 'restarting' | 'reload' | 'by-hand';

const firstState = (): State => (canUpdateFolder() ? 'idle' : 'by-hand');

const Reload = () => (
  <>
    <span>
      Open Chrome’s extensions and click <RotateCwIcon className="mx-0.5 inline size-4 align-text-bottom" aria-hidden="true" /> <Name>Reload</Name> on the bitmorepop card.
    </span>
    <ExtensionsPage />
  </>
);

/** On the Settings page, once the extension in this browser is older than the one published with this dashboard. */
export function ExtensionUpdate() {
  const version = useExtensionVersion();
  const [state, setState] = useState<State>(firstState);
  const [error, setError] = useState<string | null>(null);
  const old = version !== null && isOlder(version, __EXTENSION_VERSION__);

  const wasOld = useRef(false);
  useEffect(() => {
    if (wasOld.current && version && !old) {
      toast.success(`Extension updated to ${version}`);
      setState(firstState); // for the next version
    }
    wasOld.current = old;
  }, [version, old]);
  useEffect(() => {
    if (state !== 'restarting') return;
    const timer = setTimeout(() => setState('reload'), RESTART_MS);
    return () => clearTimeout(timer);
  }, [state]);

  if (!old) return null;

  const update = async () => {
    setState('updating');
    setError(null);
    try {
      if (!(await updateFolder())) return setState('idle');
      setState(askExtension('restart') ? 'restarting' : 'reload');
    } catch (err) {
      setError(err instanceof UpdateError ? err.message : 'Could not replace the files. Try again, or update by hand.');
      setState('idle');
    }
  };
  const busy = state === 'updating' || state === 'restarting';

  return (
    <section aria-label="Update the extension" className="flex flex-col gap-4 rounded-lg border p-3.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <p className="flex min-w-0 flex-1 basis-60 items-start gap-3">
          <CircleArrowUpIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <Name>Chrome extension {__EXTENSION_VERSION__} is available.</Name> <span className="text-muted-foreground">You have {version}.</span>
          </span>
        </p>
        {(state === 'idle' || busy) && (
          <span className="flex gap-2">
            <Button variant="ghost" className="text-muted-foreground" disabled={busy} onClick={() => (setError(null), setState('by-hand'))}>
              Update by hand
            </Button>
            <Button variant="outline" disabled={busy} aria-busy={busy} onClick={update}>
              {busy && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
              Update
            </Button>
          </span>
        )}
      </div>
      {state === 'idle' && (
        <p className="text-muted-foreground">
          Chrome may ask for the folder you loaded the extension from. To find it, open <ExtensionsPageLink /> and click Details on the bitmorepop card.
        </p>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      {state === 'reload' && (
        <div role="status" className="flex flex-col items-start gap-2.5">
          <span>The new files are in place. One step left.</span>
          <Reload />
        </div>
      )}
      {state === 'by-hand' && (
        <ol className="flex flex-col gap-4">
          <Item n={1}>
            <span>Download the new version and unzip it.</span>
            <a href={EXTENSION_ZIP} download className={cn(buttonVariants({ variant: 'outline' }))}>
              <DownloadIcon data-icon="inline-start" />
              Download update
            </a>
          </Item>
          <Item n={2}>
            <span>Replace the files in the folder you loaded the extension from.</span>
          </Item>
          <Item n={3}>
            <Reload />
          </Item>
        </ol>
      )}
    </section>
  );
}
