import { useEffect, useRef, useState, type DragEvent } from 'react';
import { CircleCheckIcon, FileArchiveIcon, Loader2Icon, UploadIcon } from 'lucide-react';
import { fileSize } from '@stagepin/shared/attachments';
import { SITE_PACK_MAX_BYTES } from '@stagepin/shared/site-pack';
import type { ProjectDTO } from '@stagepin/shared/schemas';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { errorText } from '@/lib/errors';
import { pickArchive, uploadSite, type PickedArchive } from '@/lib/site-upload';
import { cn } from '@/lib/utils';

// A site as a .zip: picking the archive and sending it, the same in the "Add a site" popup, in
// Installation and in the first steps of a site whose upload did not finish.

export const ARCHIVE_HINT = `A .zip with index.html inside, up to ${fileSize(SITE_PACK_MAX_BYTES)}.`;

type FieldProps = { id: string; archive: PickedArchive | null; disabled?: boolean; onPick: (archive: PickedArchive | null) => void };

/** Click or drop. What is wrong with an archive is said here, before anything is sent. */
export function ArchiveField({ id, archive, disabled = false, onPick }: FieldProps) {
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only the archive picked last counts.
  const latest = useRef(0);

  const pick = async (file: File | undefined) => {
    if (!file || disabled) return;
    const n = ++latest.current;
    setError(null);
    setReading(true);
    onPick(null);
    try {
      const picked = await pickArchive(file);
      if (n === latest.current) onPick(picked);
    } catch (err) {
      if (n === latest.current) setError(err instanceof Error && err.name === 'ArchiveError' ? err.message : 'Could not read this archive. Try again.');
    } finally {
      if (n === latest.current) setReading(false);
    }
  };
  const drag = (inside: boolean) => (e: DragEvent) => {
    e.preventDefault();
    setOver(inside && !disabled);
  };
  const skipped = archive?.site.skipped ?? [];

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={id}
        onDragOver={drag(true)}
        onDragLeave={drag(false)}
        onDrop={(e) => {
          drag(false)(e);
          void pick(e.dataTransfer.files[0]);
        }}
        className={cn(
          'flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-input px-3 py-2 text-sm transition-colors hover:border-primary hover:bg-primary/5',
          'has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
          archive && 'border-solid',
          over && 'border-primary bg-primary/5',
          error && 'border-destructive',
          disabled && 'pointer-events-none opacity-50',
        )}
      >
        <input
          id={id}
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          disabled={disabled}
          aria-invalid={error !== null}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = ''; // so that the same file can be picked again
          }}
        />
        {reading ? (
          <>
            <Loader2Icon className="size-4 flex-none animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
            <span role="status">Looking inside…</span>
          </>
        ) : archive ? (
          <>
            <FileArchiveIcon className="size-4 flex-none text-primary" aria-hidden="true" />
            <span className="min-w-0 truncate font-medium">{archive.name}</span>
            <span className="flex-none text-muted-foreground">{fileSize(archive.size)}</span>
            <span className="ml-auto flex-none font-medium text-primary">Change</span>
          </>
        ) : (
          <>
            <UploadIcon className="size-4 flex-none text-primary" aria-hidden="true" />
            <span>
              <span className="font-medium text-primary">Choose a .zip</span> <span className="text-muted-foreground">or drop it here</span>
            </span>
          </>
        )}
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <p id={`${id}-hint`} className="text-sm break-words text-muted-foreground">
        {skipped.length === 0 ? ARCHIVE_HINT : leftOut(skipped)}
      </p>
    </div>
  );
}

function leftOut(names: string[]): string {
  const shown = names.slice(0, 3).map((n) => n.split('/').pop());
  const more = names.length - shown.length;
  return `Left out, as only web files are uploaded: ${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`;
}

export type Upload = { state: 'idle' } | { state: 'sending'; part: number } | { state: 'done' } | { state: 'failed'; error: string };

/** Sends an archive. It goes on when the popup that started it is closed. */
export function useSiteUpload(onDone: (site: ProjectDTO) => void) {
  const [upload, setUpload] = useState<Upload>({ state: 'idle' });
  const latest = useRef(onDone);
  latest.current = onDone;

  const sending = upload.state === 'sending';
  useEffect(() => {
    if (!sending) return;
    // Leaving the page would cut the upload off.
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sending]);

  const start = async (site: ProjectDTO, archive: PickedArchive) => {
    setUpload({ state: 'sending', part: 0 });
    try {
      const done = await uploadSite(site, archive, (part) => setUpload({ state: 'sending', part }));
      latest.current(done);
      setUpload({ state: 'done' });
    } catch (err) {
      setUpload({ state: 'failed', error: err instanceof Error && err.name === 'ArchiveError' ? err.message : errorText(err, 'The site was not uploaded. Try again.') });
    }
  };
  return { upload, start: (site: ProjectDTO, archive: PickedArchive) => void start(site, archive), reset: () => setUpload({ state: 'idle' }) };
}

/** How far the upload is, or that it is over. */
export function UploadStatus({ upload, host }: { upload: Upload; host: string }) {
  if (upload.state === 'sending') {
    const percent = Math.round(upload.part * 100);
    return (
      <div className="flex flex-col gap-2 text-sm">
        <div className="flex justify-between gap-3">
          <span>{percent === 100 ? 'Putting the site online…' : 'Uploading…'}</span>
          <span className="text-muted-foreground tabular-nums">{percent}%</span>
        </div>
        <Progress value={percent} aria-label="Uploading the site" />
      </div>
    );
  }
  if (upload.state === 'failed') return <ErrorText>{upload.error}</ErrorText>;
  if (upload.state !== 'done') return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border border-success/30 bg-success/10 p-3.5 text-sm">
      <CircleCheckIcon className="mt-0.5 size-4 flex-none text-success" aria-hidden="true" />
      <span className="min-w-0 break-words">
        <span className="font-medium">The site is online at {host}.</span> You can leave comments there now.
      </span>
    </div>
  );
}

/** Pick an archive and send it, for a site that is there already. */
export function UploadForm({ site, onChange }: { site: ProjectDTO; onChange: (site: ProjectDTO) => void }) {
  const [archive, setArchive] = useState<PickedArchive | null>(null);
  const { upload, start, reset } = useSiteUpload((done) => {
    setArchive(null);
    onChange(done);
  });
  const sending = upload.state === 'sending';
  return (
    <div className="flex flex-col gap-4">
      <ArchiveField id="site-archive" archive={archive} disabled={sending} onPick={(next) => (reset(), setArchive(next))} />
      <UploadStatus upload={upload} host={site.allowedHosts[0] ?? ''} />
      {archive && !sending && (
        <Button type="button" className="self-start" onClick={() => start(site, archive)}>
          {upload.state === 'failed' ? 'Try again' : site.upload ? 'Replace the site' : 'Upload the site'}
        </Button>
      )}
    </div>
  );
}
