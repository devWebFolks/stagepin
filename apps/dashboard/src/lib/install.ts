import { BRAND } from '@stagepin/shared/brand';
import type { ProjectDTO } from '@stagepin/shared/schemas';

/** The widget has run on staging. A project with comments counts, whenever the widget was last seen. */
export function isInstalled(project: ProjectDTO): boolean {
  return project.widgetSeenAt !== null || project.lastCommentAt !== null;
}

/** The staging site with the widget's team sign-in. */
export function siteUrl(host: string): string {
  return `https://${host}/?${BRAND.slug}=signin`;
}
