import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CodeXmlIcon, Loader2Icon, PuzzleIcon, UploadIcon } from 'lucide-react';
import { HostnameSchema, type ProjectDTO, type ProjectResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { navigate } from '../router';
import { EXTENSION_TEXT, ExtensionSetup } from '@/components/extension-setup';
import { INSTALL_TEXT, InstallCheckStatus, SnippetField, useInstallCheck } from '@/components/install-code';
import { ErrorText } from '@/components/page';
import { ArchiveField, UploadStatus, useSiteUpload } from '@/components/site-archive';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { errorText } from '@/lib/errors';
import { saveInstallMethod, type InstallMethod } from '@/lib/extension';
import { isInstalled } from '@/lib/install';
import type { PickedArchive } from '@/lib/site-upload';
import { useSites } from '@/lib/sites';
import { cn } from '@/lib/utils';
import { useInstallWatch } from '@/pages/project-install';

type Method = InstallMethod | 'archive';

const METHODS: { value: Method; icon: ReactNode; title: string; text: string; soon?: boolean }[] = [
  { value: 'snippet', icon: <CodeXmlIcon />, title: 'Code snippet', text: 'Works on all browsers and mobile, accessible to all reporters.' },
  { value: 'extension', icon: <PuzzleIcon />, title: 'Chrome extension', text: 'No code on the site. Only for your team, each in their own Chrome.' },
  { value: 'archive', icon: <UploadIcon />, title: 'Upload the site', text: 'Upload a .zip of the site, and we host a copy to review.' },
];

/** Two steps in one popup: what the site is, then the code in its head, the extension in Chrome or the upload. */
export function NewSiteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [site, setSite] = useState<ProjectDTO | null>(null);
  const [method, setMethod] = useState<InstallMethod>('snippet');
  const [archive, setArchive] = useState<PickedArchive | null>(null);
  const { reload } = useSites();

  useEffect(() => {
    if (open) (setSite(null), setArchive(null));
  }, [open]);

  const close = () => {
    onClose();
    if (site) void reload();
  };

  const created = (next: ProjectDTO, chosen: InstallMethod) => {
    saveInstallMethod(next.id, chosen);
    setMethod(chosen);
    setSite(next);
  };
  const toSite = () => {
    onClose();
    if (site) navigate(`/projects/${site.id}`);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-6 overflow-y-auto p-6 sm:max-w-lg">
        {!site ? (
          <AboutStep archive={archive} onArchive={setArchive} onCreated={created} />
        ) : site.hosted && archive ? (
          <UploadStep site={site} archive={archive} onArchive={setArchive} onDone={toSite} />
        ) : method === 'extension' ? (
          <ExtensionStep site={site} onChange={setSite} onDone={toSite} />
        ) : (
          <InstallStep site={site} onDone={toSite} />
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

/** "toggl-case-study.zip" as people would write it: Toggl case study. */
function nameFrom(file: string): string {
  const words = file.replace(/\.zip$/i, '').replace(/[-_\s]+/g, ' ').trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 120);
}

type ArchiveProps = { archive: PickedArchive | null; onArchive: (archive: PickedArchive | null) => void };

function AboutStep({ archive, onArchive, onCreated }: ArchiveProps & { onCreated: (site: ProjectDTO, method: InstallMethod) => void }) {
  const { hosting, free } = useSites();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [method, setMethod] = useState<Method>('snippet');
  const [addressError, setAddressError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const pickArchive = (picked: PickedArchive | null) => {
    onArchive(picked);
    if (picked && !name.trim()) setName(nameFrom(picked.name));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const upload = method === 'archive';
    if (upload && !archive) return;
    const host = HostnameSchema.safeParse(address);
    if (!upload && !host.success) {
      setAddressError(address.trim() ? (host.error.issues[0]?.message ?? 'That is not a site address') : 'Enter the address, such as acme.webflow.io');
      return;
    }
    setAddressError(null);
    setError(null);
    setSaving(true);
    try {
      // As typed: the API also keeps http:// and the port.
      const { project } = await api<ProjectResponse>('POST', '/projects', { name: name.trim(), ...(upload ? { hosted: true } : { allowedHosts: [address.trim()] }) });
      onCreated(project, method === 'extension' ? 'extension' : 'snippet');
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
      {/* In the place of the address, which an uploaded site gets from us. */}
      <div className={cn('flex flex-col gap-2', method !== 'archive' && 'hidden')}>
        <Label htmlFor="new-site-archive">Site archive</Label>
        <ArchiveField id="new-site-archive" archive={archive} onPick={pickArchive} />
      </div>
      <div className={cn('flex flex-col gap-2', method === 'archive' && 'hidden')}>
        <Label htmlFor="site-host">URL address</Label>
        <Input
          id="site-host"
          className="h-10"
          required
          maxLength={300}
          placeholder="acme.webflow.io"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={addressError !== null}
          aria-describedby={addressError ? 'site-host-error' : undefined}
          value={address}
          onChange={(e) => (setAddress(e.target.value), setAddressError(null))}
        />
        {addressError && (
          <p id="site-host-error" className="text-sm text-destructive">
            {addressError}
          </p>
        )}
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium">How to add bitmorepop to the site</legend>
        <RadioGroup value={method} onValueChange={(v) => setMethod(v as Method)} className="gap-2">
          {METHODS.map((m) => {
            // The other ways are part of Unlimited.
            const paid = free && m.value !== 'snippet';
            return { ...m, paid, soon: paid || (m.value === 'archive' && !hosting) };
          }).map((m) => (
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
                      {m.paid ? 'Unlimited' : 'Coming soon'}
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
      <Button type="submit" size="lg" className="w-full" disabled={saving || !name.trim() || (method === 'archive' && !archive)} aria-busy={saving}>
        {saving && <Loader2Icon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" />}
        Continue
      </Button>
    </form>
  );
}

function UploadStep({ site, archive, onArchive, onDone }: ArchiveProps & { site: ProjectDTO; archive: PickedArchive; onDone: () => void }) {
  const { put } = useSites();
  const { upload, start } = useSiteUpload(put);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    start(site, archive);
  }, []);
  const failed = upload.state === 'failed';

  return (
    <div className="flex flex-col gap-6">
      <DialogHeader className="gap-2">
        <DialogTitle className="text-2xl font-semibold tracking-tight">
          {upload.state === 'done' ? 'The site is ready' : failed ? 'The site was not uploaded' : 'Uploading the site'}
        </DialogTitle>
        <Steps step={2} />
      </DialogHeader>
      {failed && <ArchiveField id="retry-archive" archive={archive} onPick={(next) => next && onArchive(next)} />}
      <UploadStatus upload={upload} host={site.allowedHosts[0] ?? ''} />
      {failed ? (
        <Button size="lg" className="w-full" onClick={() => start(site, archive)}>
          Try again
        </Button>
      ) : (
        <Button size="lg" className="w-full" disabled={upload.state !== 'done'} onClick={onDone}>
          Go to the site
        </Button>
      )}
    </div>
  );
}

function InstallStep({ site, onDone }: { site: ProjectDTO; onDone: () => void }) {
  const { check, run } = useInstallCheck(site, { watch: true });
  const found = check.state === 'found';

  return (
    <div className="flex flex-col gap-6">
      <DialogHeader className="gap-2">
        <DialogTitle className="text-2xl font-semibold tracking-tight">Paste the code</DialogTitle>
        <Steps step={2} />
        <DialogDescription className="pt-2 text-base">{INSTALL_TEXT}</DialogDescription>
      </DialogHeader>
      <SnippetField site={site} />
      <InstallCheckStatus site={site} check={check} />
      <div className="flex flex-col gap-2">
        {found ? (
          <Button size="lg" className="w-full" onClick={onDone}>
            Go to the site
          </Button>
        ) : (
          <Button size="lg" className="w-full" disabled={check.state === 'checking'} onClick={run}>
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

function ExtensionStep({ site, onChange, onDone }: { site: ProjectDTO; onChange: (site: ProjectDTO) => void; onDone: () => void }) {
  useInstallWatch(site, onChange);
  const running = isInstalled(site);

  return (
    <div className="flex flex-col gap-6">
      <DialogHeader className="gap-2">
        <DialogTitle className="text-2xl font-semibold tracking-tight">{running ? 'Comments are on' : 'Turn on the extension'}</DialogTitle>
        <Steps step={2} />
        <DialogDescription className="pt-2 text-base">
          {running ? `You can comment on ${site.allowedHosts[0]} now. Teammates need the extension too.` : EXTENSION_TEXT}
        </DialogDescription>
      </DialogHeader>
      {running ? (
        <Button size="lg" className="w-full" onClick={onDone}>
          Go to the site
        </Button>
      ) : (
        <>
          <ExtensionSetup site={site} onChange={onChange} />
          <Button variant="ghost" className="w-full text-muted-foreground" onClick={onDone}>
            I’ll do it later
          </Button>
        </>
      )}
    </div>
  );
}
