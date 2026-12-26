import { ATTACHMENTS_MAX_BYTES, MAX_ATTACHMENTS } from '@stagepin/shared/attachments';
import { useEffect, useRef, useState } from 'preact/hooks';
import { loadPageTools } from './auto-capture';
import { errorMessage } from './util';

/** An image has a preview, any other file its name. */
export type Picked = { blob: Blob; url: string; name?: undefined } | { blob: Blob; url?: undefined; name: string };

/** The files of a paste; text and anything else in it is left to the browser. */
function pastedFiles(items: DataTransferItemList | undefined): File[] {
  return Array.from(items ?? [])
    .map((item) => (item.kind === 'file' ? item.getAsFile() : null))
    .filter((file): file is File => file !== null);
}

/** Images and files waiting to go with a comment or a reply: picked, pasted or dropped. */
export function useFiles() {
  const [list, setList] = useState<Picked[]>([]);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Previews live as long as the field.
  const urls = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const pick = (file: Blob, name: string | null) => {
    if (name !== null) return setList((all) => [...all, { blob: file, name }]);
    const url = URL.createObjectURL(file);
    urls.current.add(url);
    setList((all) => [...all, { blob: file, url }]);
  };

  const attach = async (files: File[]) => {
    if (files.length === 0 || adding) return;
    const problems = new Set<string>();
    let room = MAX_ATTACHMENTS - list.length;
    let left = ATTACHMENTS_MAX_BYTES - list.reduce((sum, { blob }) => sum + blob.size, 0);
    setError(null);
    setAdding(true);
    for (const file of files) {
      if (room === 0) {
        problems.add(`You can add up to ${MAX_ATTACHMENTS} files`);
        break;
      }
      try {
        const { blob, name } = await (await loadPageTools()).prepareFile(file);
        if (!alive.current) return;
        if (blob.size > left) throw new Error('Files can take up to 10 MB in total');
        pick(blob, name);
        room--;
        left -= blob.size;
      } catch (err) {
        problems.add(errorMessage(err, 'Could not read the file'));
      }
    }
    if (!alive.current) return;
    setAdding(false);
    if (problems.size > 0) setError([...problems].join('. '));
  };

  const remove = (picked: Picked) => {
    setList((all) => all.filter((i) => i !== picked));
    setError(null);
    if (picked.url === undefined) return;
    URL.revokeObjectURL(picked.url);
    urls.current.delete(picked.url);
  };

  return {
    list,
    adding,
    dragging,
    error,
    setError,
    attach,
    remove,
    clear: () => list.forEach(remove),
    onPaste: (e: ClipboardEvent) => {
      const files = pastedFiles(e.clipboardData?.items);
      if (files.length === 0) return;
      e.preventDefault();
      void attach(files);
    },
    /** For the whole popover, so that a file dropped beside the field does not replace the page. */
    drop: {
      onDragOver: (e: DragEvent) => {
        e.preventDefault();
        setDragging(true);
      },
      onDragLeave: () => setDragging(false),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setDragging(false);
        void attach(Array.from(e.dataTransfer?.files ?? []));
      },
    },
  };
}

export type Files = ReturnType<typeof useFiles>;
