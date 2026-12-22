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

/** Gives the text to copy by hand. One click selects all of it. */
export function offerToCopy(text: string) {
  toast.error('Could not copy. Copy it by hand:', {
    description: <span className="font-mono text-xs break-all select-all">{text}</span>,
    duration: 60_000,
    closeButton: true,
  });
}
