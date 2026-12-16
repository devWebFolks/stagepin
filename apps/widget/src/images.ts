import { MAX_IMAGES } from '@stagepin/shared/attachments';
import { useEffect, useRef, useState } from 'preact/hooks';
import { isAcceptedImage, isStorableImage, prepareScreenshot } from './image';
import { SCREENSHOT_MAX_BYTES } from './limits';
import { errorMessage } from './util';

export type Picked = { blob: Blob; url: string };

/** The image files of a paste; text and anything else in it is left to the browser. */
function pastedImages(items: DataTransferItemList | undefined): File[] {
  return Array.from(items ?? [])
    .map((item) => (item.kind === 'file' ? item.getAsFile() : null))
    .filter((file): file is File => file !== null && isAcceptedImage(file));
}

/** Images waiting to go with a comment or a reply: picked, pasted or dropped. */
export function useImages() {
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

  const pick = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.add(url);
    setList((all) => [...all, { blob, url }]);
  };

  const attach = async (files: File[]) => {
    if (files.length === 0 || adding) return;
    const problems = new Set<string>();
    const good = files.filter((file) => {
      if (!isAcceptedImage(file)) problems.add('Use PNG, JPEG, WebP, AVIF or HEIC images');
      else if (file.size > SCREENSHOT_MAX_BYTES) problems.add('An image is larger than 5 MB');
      else return true;
      return false;
    });
    const room = MAX_IMAGES - list.length;
    if (good.length > room) problems.add(`You can add up to ${MAX_IMAGES} images`);
    setError(null);
    setAdding(true);
    for (const file of good.slice(0, room)) {
      try {
        // AVIF and HEIC are converted right away so that the preview works in every browser.
        const blob = isStorableImage(file) ? file : await prepareScreenshot(file);
        if (!alive.current) return;
        pick(blob);
      } catch (err) {
        problems.add(errorMessage(err, 'Could not read the image'));
      }
    }
    if (!alive.current) return;
    setAdding(false);
    if (problems.size > 0) setError([...problems].join('. '));
  };

  const remove = (picked: Picked) => {
    setList((all) => all.filter((i) => i !== picked));
    setError(null);
    URL.revokeObjectURL(picked.url);
    urls.current.delete(picked.url);
  };

  return {
    list,
    adding,
    dragging,
    error,
    setError,
    pick,
    attach,
    remove,
    clear: () => list.forEach(remove),
    onPaste: (e: ClipboardEvent) => {
      const files = pastedImages(e.clipboardData?.items);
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

export type Images = ReturnType<typeof useImages>;
