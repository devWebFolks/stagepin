import type { ProjectDTO, ProjectResponse, StartUploadInput, StartUploadResponse } from '@stagepin/shared/schemas';
import { siteAddress, type InstallCheckResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import type { SiteFiles } from './site-archive';

/** An archive that has been looked through and will do. */
export type PickedArchive = { name: string; size: number; site: SiteFiles };

export async function pickArchive(file: File): Promise<PickedArchive> {
  const { readArchive } = await import('./site-archive');
  return { name: file.name, size: file.size, site: await readArchive(file) };
}

/** Puts the site online at its address, in place of the version there. `onProgress` gets 0 to 1. */
export async function uploadSite(project: ProjectDTO, archive: PickedArchive, onProgress: (part: number) => void): Promise<ProjectDTO> {
  const { packSite } = await import('./site-archive');
  const { pack, indexStart } = await packSite(archive.site, project.publicKey);
  const input: StartUploadInput = { fileName: archive.name, size: pack.size, indexStart };
  const { id, uploadUrl } = await api<StartUploadResponse>('POST', `/projects/${project.id}/uploads`, input);
  await send(uploadUrl, pack, onProgress);
  const done = (await api<ProjectResponse>('POST', `/projects/${project.id}/uploads/${id}/finish`)).project;
  // Looks at the page as it is now, which also finds the picture for the site's card.
  const url = siteAddress(done.allowedHosts[0] ?? '', done.origins);
  const looked = await api<InstallCheckResponse>('POST', `/projects/${project.id}/install-check`, { url }).catch(() => null);
  if (!looked?.installed) return done;
  return (await api<ProjectResponse>('GET', `/projects/${project.id}`).catch(() => ({ project: done }))).project;
}

/** fetch() does not say how much has been sent. */
function send(url: string, body: Blob, onProgress: (part: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new RequestError('network', 'The upload stopped. Check your connection and try again.', 0));
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    request.onload = () => (request.status < 300 ? resolve() : failed());
    request.onerror = request.onabort = failed;
    request.send(body);
  });
}
