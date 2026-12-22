import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CircleCheckIcon, CodeXmlIcon, InfoIcon, Loader2Icon, PuzzleIcon, UploadIcon } from 'lucide-react';
import { normalizeHost, type InstallCheckResponse, type ProjectDTO, type ProjectResponse } from '@stagepin/shared/schemas';
import { api, WIDGET_URL } from '../api';
import { navigate } from '../router';
import { CopyButton } from '@/components/copy-button';
import { ErrorText } from '@/components/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { errorText } from '@/lib/errors';
import { useSites } from '@/lib/sites';
import { cn } from '@/lib/utils';

type Method = 'snippet' | 'extension' | 'archive';

const METHODS: { value: Method; icon: ReactNode; title: string; text: string; soon?: boolean }[] = [
  { value: 'snippet', icon: <CodeXmlIcon />, title: 'Code in the head', text: "One line in the site's code. Works for everyone, on any device." },
  { value: 'extension', icon: <PuzzleIcon />, title: 'Chrome extension', text: 'No code on the site. Each teammate turns it on in Chrome.', soon: true },
  { value: 'archive', icon: <UploadIcon />, title: 'Upload the site', text: 'Upload a .zip of the site, and we host a copy to review.', soon: true },
];

/** Two steps in one popup: what the site is, then the code in its head and a check that it is there. */
export function NewSiteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [site, setSite] = useState<ProjectDTO | null>(null);
  const { reload } = useSites();

  useEffect(() => {
    if (open) setSite(null);
  }, [open]);

  const close = () => {
    onClose();
    if (site) void reload();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="gap-6 p-6 sm:max-w-lg">
        {site ? (
          <InstallStep site={site} onDone={() => (onClose(), navigate(`/projects/${site.id}`))} />
        ) : (
          <AboutStep onCreated={setSite} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Steps({ step }: { step: 1 | 2 }) {
  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      Step {step} of 2
      <span className="flex gap-1" aria-hidden="true">
        <span className="h-1 w-8 rounded-full bg-primary" />
        <span className={cn('h-1 w-8 rounded-full', step === 2 ? 'bg-primary' : 'bg-muted')} />
      </span>
    </div>
  );
}

function AboutStep({ onCreated }: { onCreated: (site: ProjectDTO) => void }) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [method, setMethod] = useState<Method>('snippet');
  const [addressError, setAddressError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const host = normalizeHost(address);
    if (!host) {
      setAddressError('Enter the address, such as acme.webflow.io');
      return;
    }
    setAddressError(null);
    setError(null);
    setSaving(true);
    try {
      const { project } = await api<ProjectResponse>('POST', '/projects', { name: name.trim(), allowedHosts: [host] });
      onCreated(project);
    } catch (err) {
      setError(errorText(err, 'Could not add the site'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
      <DialogHeader className="gap-2">
        <DialogTitle className="text-2xl font-semibold tracking-tight">Add a site</DialogTitle>
        <Steps step={1} />
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor="site-name">Site name</Label>
        <Input id="site-name" className="h-10" required maxLength={120} placeholder="Acme website" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="site-host">Staging address</Label>
        <Input
          id="site-host"
          className="h-10"
          required
          maxLength={300}
          placeholder="acme.webflow.io"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={addressError !== null}
          aria-describedby="site-host-hint"
          value={address}
          onChange={(e) => (setAddress(e.target.value), setAddressError(null))}
        />
        <p id="site-host-hint" className={cn('text-sm', addressError ? 'text-destructive' : 'text-muted-foreground')}>
          {addressError ?? 'Stagepin works only here, so visitors of the live site never see it.'}
        </p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium">How to add Stagepin to the site</legend>
        <RadioGroup value={method} onValueChange={(v) => setMethod(v as Method)} className="gap-2">
          {METHODS.map((m) => (
            <label
              key={m.value}
              className={cn(
                'flex items-start gap-3 rounded-lg border p-3.5 transition-colors',
                m.soon ? 'cursor-not-allowed bg-muted/40' : 'cursor-pointer hover:bg-muted/50',
                method === m.value && 'border-primary bg-primary/5 ring-1 ring-primary hover:bg-primary/5',
              )}
            >
              <span className={cn('mt-0.5 [&_svg]:size-5', m.soon ? 'text-muted-foreground' : 'text-primary')} aria-hidden="true">
                {m.icon}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn('flex items-center gap-2 font-medium', m.soon && 'text-muted-foreground')}>
                  {m.title}
                  {m.soon && (
                    <Badge variant="secondary" className="font-normal">
                      Coming soon
                    </Badge>
                  )}
                </span>
                <span className="text-sm text-muted-foreground">{m.text}</span>
              </span>
              <RadioGroupItem value={m.value} disabled={m.soon} className="mt-0.5" />
            </label>
          ))}
        </RadioGroup>
      </fieldset>
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" size="lg" className="w-full" disabled={saving || !name.trim()} aria-busy={saving}>
        {saving && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Continue
      </Button>
    </form>
  );
}

type Check = { state: 'idle' } | { state: 'checking' } | { state: 'found' } | { state: 'missing'; reason: string };

function InstallStep({ site, onDone }: { site: ProjectDTO; onDone: () => void }) {
  const host = site.allowedHosts[0];
  const snippet = `<script defer src="${WIDGET_URL}" data-project="${site.publicKey}"></script>`;
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  // Only the newest check that was asked for speaks; an older one that answers late is ignored.
  const latest = useRef(0);

  // `quiet`: a look on opening or on coming back to the tab, which reports only good news.
  const run = async (quiet: boolean) => {
    const n = quiet ? latest.current : ++latest.current;
    if (!quiet) setCheck({ state: 'checking' });
    let next: Check | null;
    try {
      const result = await api<InstallCheckResponse>('POST', `/projects/${site.id}/install-check`, { url: `https://${host}/` });
      next = result.installed ? { state: 'found' } : { state: 'missing', reason: result.reason ?? 'The code is not on that page yet.' };
    } catch (err) {
      next = { state: 'missing', reason: errorText(err, 'The check did not finish. Try again.') };
    }
    if (quiet ? next.state === 'found' : n === latest.current) setCheck(next);
  };

  useEffect(() => {
    void run(true);
    const onFocus = () => void run(true);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.id]);

  const found = check.state === 'found';
  return (
    <div className="flex flex-col gap-6">
      <DialogHeader className="gap-2">
        <DialogTitle className="text-2xl font-semibold tracking-tight">Paste the code</DialogTitle>
        <Steps step={2} />
        <DialogDescription className="pt-2 text-base">
          Add this line to the head of every page on <span className="font-medium whitespace-nowrap text-foreground">{host}</span>, then publish the site.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <div className="relative rounded-lg border bg-muted/50">
          <pre data-testid="snippet" className="overflow-x-auto p-3.5 pr-24 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
            <code>{snippet}</code>
          </pre>
          <div className="absolute top-2.5 right-2.5">
            <CopyButton text={snippet} label="Copy" />
          </div>
        </div>
        <p className="text-sm text-muted-foreground">In Webflow: Site settings → Custom code → Head code.</p>
      </div>
      <div
        role="status"
        className={cn(
          'flex items-start gap-3 rounded-lg border p-3.5 text-sm [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0',
          found && 'border-success/30 bg-success/10',
          check.state === 'missing' && 'border-destructive/30 bg-destructive/5',
        )}
      >
        {check.state === 'checking' ? (
          <>
            <Loader2Icon className="animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
            Looking for the code on {host}…
          </>
        ) : found ? (
          <>
            <CircleCheckIcon className="text-success" aria-hidden="true" />
            <span>
              <span className="font-medium">The code is on {host}.</span> You can leave comments there now.
            </span>
          </>
        ) : check.state === 'missing' ? (
          <>
            <InfoIcon className="text-destructive" aria-hidden="true" />
            <span>
              <span className="font-medium">Not found yet.</span> {check.reason}
            </span>
          </>
        ) : (
          <>
            <InfoIcon className="text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Once the site is published, check that the code is there.</span>
          </>
        )}
      </div>
      <div className="flex flex-col gap-2">
        {found ? (
          <Button size="lg" className="w-full" onClick={onDone}>
            Go to the site
          </Button>
        ) : (
          <Button size="lg" className="w-full" disabled={check.state === 'checking'} onClick={() => void run(false)}>
            Check installation
          </Button>
        )}
        {!found && (
          <Button variant="ghost" className="w-full text-muted-foreground" onClick={onDone}>
            I’ll do it later
          </Button>
        )}
      </div>
    </div>
  );
}
