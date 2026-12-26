import { ATTACHMENTS_MAX_BYTES, extensionOf, isFileType } from '@stagepin/shared/attachments';
import { fileProblem } from '@stagepin/shared/file-check';
import { isAcceptedImage, prepareScreenshot } from './image';

/** An image fit for sending, or a file as it is, with its name. Says why when it cannot be added. */
export async function prepareFile(file: File): Promise<{ blob: Blob; name: string | null }> {
  const image = isAcceptedImage(file);
  if (!image && !isFileType(extensionOf(file.name))) throw new Error(`${file.name} is a type of file that can't be added`);
  if (file.size === 0) throw new Error(`${file.name} is empty`);
  // One that is too large is refused next, no need to read it.
  if (!image && file.size <= ATTACHMENTS_MAX_BYTES) {
    const problem = fileProblem(new Uint8Array(await file.arrayBuffer()), extensionOf(file.name));
    if (problem) throw new Error(`${file.name} ${problem}`);
  }
  // Images are made smaller right away: the limit is for what is sent, and AVIF and HEIC have a
  // preview in every browser only after that.
  return image ? { blob: await prepareScreenshot(file), name: null } : { blob: file, name: file.name };
}
