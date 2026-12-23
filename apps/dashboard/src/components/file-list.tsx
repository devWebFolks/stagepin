import { useState } from 'react';
import { DownloadIcon, ExternalLinkIcon, FileIcon, FileArchiveIcon, FileSpreadsheetIcon, FileTextIcon, FileVideoIcon, ImageIcon } from 'lucide-react';
import { extensionOf, fileSize, isShown, type FileDTO } from '@stagepin/shared/attachments';
import { openFile } from '@stagepin/shared/open-file';
import { apiFile } from '@/api';
import { ErrorText } from '@/components/page';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/errors';

const ICONS = [
  { icon: FileTextIcon, of: 'pdf doc docx odt rtf pages txt md' },
  { icon: FileSpreadsheetIcon, of: 'xls xlsx ods csv tsv numbers' },
  { icon: FileArchiveIcon, of: 'zip rar 7z' },
  { icon: FileVideoIcon, of: 'mp4 m4v mov webm avi mkv' },
  { icon: ImageIcon, of: 'gif svg ai eps psd tif tiff bmp' },
].flatMap(({ icon, of }) => of.split(' ').map((extension) => [extension, icon] as const));
const iconOf = new Map(ICONS);

/** Files of a comment. A click opens one in a new tab when the browser can show it, or saves it. */
export function FileList({ base, list = [] }: { base: string; list: FileDTO[] | undefined }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (list.length === 0) return null;
  const open = async (file: FileDTO) => {
    setBusy(file.path);
    setError(null);
    try {
      await openFile(file, () => apiFile(`${base}/${file.path}`));
    } catch (err) {
      setError(errorText(err, 'Could not open the file'));
    }
    setBusy(null);
  };
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2" aria-label="Files">
        {list.map((file) => {
          const Icon = iconOf.get(extensionOf(file.name)) ?? FileIcon;
          const shown = isShown(file.name);
          return (
            <li key={file.path}>
              <Button
                variant="outline"
                size="lg"
                className="w-full justify-start gap-3 px-3 font-normal"
                aria-label={`${shown ? 'Open' : 'Download'} ${file.name}`}
                title={file.name}
                disabled={busy !== null}
                onClick={() => void open(file)}
              >
                <Icon className="text-primary" />
                <span className="min-w-0 truncate">{file.name}</span>
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">{fileSize(file.size)}</span>
                {shown ? <ExternalLinkIcon className="text-muted-foreground" /> : <DownloadIcon className="text-muted-foreground" />}
              </Button>
            </li>
          );
        })}
      </ul>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
