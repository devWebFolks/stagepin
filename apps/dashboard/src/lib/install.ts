import { BRAND } from '@stagepin/shared/brand';
import type { ProjectDTO } from '@stagepin/shared/schemas';

/** The widget has run on staging. A project with comments counts, whenever the widget was last seen. */
export function isInstalled(project: ProjectDTO): boolean {
  return project.widgetSeenAt !== null || project.lastCommentAt !== null;
}

/**
 * The staging site with the widget's team sign-in. With a name, the widget's button reads
 * "Continue as <name>"; the name is only a label, sign-in still goes through the dashboard.
 */
export function siteUrl(host: string, name?: string): string {
  const url = new URL(`https://${host}/`);
  url.searchParams.set(BRAND.slug, 'signin');
  if (name) url.searchParams.set(`${BRAND.slug}-as`, name);
  return url.toString();
}
