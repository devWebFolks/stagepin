import { extensionOf, fileSize, isShown, type FileDTO } from '@stagepin/shared/attachments';
import { useEffect, useState } from 'preact/hooks';
import { loadPageTools } from './auto-capture';

/** The kind of a file, its name and its size on one line. */
export function FileLabel({ name, size }: { name: string; size: number }) {
  return (
    <>
      <span class="file-kind" aria-hidden="true">
        {extensionOf(name)}
      </span>
      <span class="file-name" title={name}>
        {name}
      </span>
      <span class="file-size">{fileSize(size)}</span>
    </>
  );
}

/** The files of a comment or a reply. A click opens one in a new tab or saves it. */
export function FileList({ list = [], load }: { list: FileDTO[] | undefined; load: (path: string) => Promise<Blob> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // There before the click: a browser lets a click open a tab only at once.
  useEffect(() => void (list.length > 0 && loadPageTools().catch(() => undefined)), []);
  if (list.length === 0) return null;
  const open = async (file: FileDTO) => {
    if (busy) return;
    setBusy(file.path);
    setFailed(false);
    await loadPageTools()
      .then((tools) => tools.openFile(file, () => load(file.path)))
      .catch(() => setFailed(true));
    setBusy(null);
  };
  return (
    <>
      <ul class="files" aria-label="Files">
        {list.map((file) => (
          <li key={file.path}>
            <button type="button" class="file" aria-label={`${isShown(file.name) ? 'Open' : 'Download'} ${file.name}`} aria-busy={busy === file.path} onClick={() => void open(file)}>
              <FileLabel name={file.name} size={file.size} />
            </button>
          </li>
        ))}
      </ul>
      {failed && (
        <div class="error" role="alert">
          Could not open the file. Try again.
        </div>
      )}
    </>
  );
}
