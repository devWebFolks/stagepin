import { toast } from 'sonner';

/**
 * Copies a text and says whether it worked. It fails without access to the clipboard: on a
 * page over http, when the browser asks and is refused, or when the click was too long ago.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The same for a text that is still on its way. The browser is told at the click, because Safari
 * lets nothing be copied once an answer from the server has been waited for.
 */
export async function copyComing(coming: Promise<string>): Promise<boolean> {
  if (typeof ClipboardItem === 'undefined') return copyText(await coming);
  try {
    const blob = coming.then((text) => new Blob([text], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    return true;
  } catch {
    // Older browsers take only a ready blob. A text that did not come throws here.
    return copyText(await coming);
  }
}

/** Gives the text to copy by hand. One click selects all of it. */
export function offerToCopy(text: string) {
  toast.error('Could not copy. Copy it by hand:', {
    description: <span className="font-mono text-xs break-all select-all">{text}</span>,
    duration: 60_000,
    closeButton: true,
  });
}

/** Saves a text as a file. */
export function saveText(name: string, text: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads the address a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
