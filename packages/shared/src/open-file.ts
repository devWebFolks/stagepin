import { isShown, type FileDTO } from '@stagepin/shared/attachments';

/**
 * Shows a file in a new tab when the browser can, or saves it. Call it right in the click:
 * a tab opened later, once the file is here, would be blocked.
 */
export async function openFile(file: FileDTO, load: () => Promise<Blob>): Promise<void> {
  const tab = isShown(file.name) ? window.open('', '_blank') : null;
  try {
    const url = URL.createObjectURL(await load());
    if (tab) {
      tab.location.replace(url);
    } else {
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
    }
    // Long enough for the tab or the download to take it over; a video in the tab reads on from it.
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}
