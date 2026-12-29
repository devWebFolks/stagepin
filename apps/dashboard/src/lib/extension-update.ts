import { unzip } from 'fflate';
import { BRAND } from '@stagepin/shared/brand';
import { EXTENSION_ZIP } from '@/lib/extension';

// Chrome updates by itself only what comes from its store. An extension loaded from a folder is
// updated here instead: the person shows the folder once, and the new files are written into it.

/** Chrome's own API, not in TypeScript's DOM types yet. Brave and others leave the picker out. */
type Folder = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};
type Picker = (options: { id: string; mode: 'readwrite' }) => Promise<Folder>;
const picker = () => (window as { showDirectoryPicker?: Picker }).showDirectoryPicker;

export const canUpdateFolder = () => picker() !== undefined;

/** What went wrong, in words for people. */
export class UpdateError extends Error {}

const DB = `${BRAND.slug}-extension`;
const STORE = 'folder';

/** The folder is remembered in this browser. Chrome still asks before it lets a page write there. */
async function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
const remembered = () => store<Folder | undefined>('readonly', (s) => s.get(STORE)).catch(() => undefined);
const remember = (folder: Folder) => store('readwrite', (s) => s.put(folder, STORE)).catch(() => undefined);
const forget = () => store('readwrite', (s) => s.delete(STORE)).catch(() => undefined);

/** Nothing is written into a folder that does not hold this extension. */
async function holdsExtension(folder: Folder): Promise<boolean> {
  try {
    const file = await (await folder.getFileHandle('manifest.json')).getFile();
    return (JSON.parse(await file.text()) as { name?: string }).name === BRAND.name;
  } catch {
    return false;
  }
}

/** The folder with leave to write there, or null when the person closed Chrome's window or said no. */
async function openFolder(): Promise<Folder | null> {
  const known = await remembered();
  if (known) {
    const mode = { mode: 'readwrite' } as const;
    const allowed = (await known.queryPermission(mode)) === 'granted' || (await known.requestPermission(mode)) === 'granted';
    if (!allowed) return null;
    if (await holdsExtension(known)) return known;
    await forget(); // moved or deleted since; the next click asks for it again
    throw new UpdateError('The extension is no longer in the folder you chose before. Click Update to choose it again.');
  }
  let folder: Folder;
  try {
    folder = await picker()!({ id: DB, mode: 'readwrite' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
  if (!(await holdsExtension(folder))) throw new UpdateError(`${folder.name} is not the folder of the extension. Choose the one with manifest.json in it.`);
  await remember(folder);
  return folder;
}

async function newFiles(): Promise<[string, Uint8Array<ArrayBuffer>][]> {
  const res = await fetch(EXTENSION_ZIP, { cache: 'no-cache' });
  if (!res.ok) throw new UpdateError('Could not download the update. Try again.');
  const zip = new Uint8Array(await res.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => unzip(zip, (err, data) => (err ? reject(err) : resolve(data))));
  if (!files['manifest.json']) throw new UpdateError('Could not download the update. Try again.');
  // The manifest goes last: until it is there, the folder still says it is the old version.
  return (Object.entries(files) as [string, Uint8Array<ArrayBuffer>][])
    .filter(([path]) => !path.endsWith('/'))
    .sort(([a], [b]) => Number(a === 'manifest.json') - Number(b === 'manifest.json'));
}

/** Puts the new version into the extension's folder. Call it from a click: Chrome asks for the folder. False when nothing was done. */
export async function updateFolder(): Promise<boolean> {
  const folder = await openFolder();
  if (!folder) return false;
  for (const [path, bytes] of await newFiles()) {
    const parts = path.split('/');
    const name = parts.pop()!;
    let dir: FileSystemDirectoryHandle = folder;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await out.write(bytes);
    await out.close();
  }
  return true;
}

/** Asks the extension to start again from its folder. False when it is too old to know how (before 0.3.2). */
export const restartExtension = () => !document.documentElement.dispatchEvent(new Event('stagepin:restart-extension', { cancelable: true }));
