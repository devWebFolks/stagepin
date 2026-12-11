import { BRAND } from '@stagepin/shared/brand';
import type { ProjectDTO } from '@stagepin/shared/schemas';

// When this browser last showed each project's comments, for the "new comments" dot.
const key = (projectId: string) => `${BRAND.slug}:seen:${projectId}`;

export function markSeen(projectId: string, at = new Date().toISOString()): void {
  try {
    localStorage.setItem(key(projectId), at);
  } catch {
    // Storage blocked: the dot stays.
  }
}

/** A guest wrote something since the comments were last open here. */
export function hasNews(project: ProjectDTO): boolean {
  if (!project.lastGuestCommentAt) return false;
  try {
    const seen = localStorage.getItem(key(project.id));
    return seen === null || seen < project.lastGuestCommentAt;
  } catch {
    return false;
  }
}
