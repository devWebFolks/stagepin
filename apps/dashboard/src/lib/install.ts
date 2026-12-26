import { BRAND } from '@stagepin/shared/brand';
import { siteLink } from '@stagepin/shared/links';
import { siteAddress, type ProjectDTO } from '@stagepin/shared/schemas';
import { BASE } from '../router';

/** The widget has run on staging. A project with comments counts, whenever the widget was last seen. */
export function isInstalled(project: ProjectDTO): boolean {
  return project.widgetSeenAt !== null || project.lastCommentAt !== null;
}

/**
 * The site's one link, the same behind "Open site" and in Share: the team comes in under their
 * own names, everyone else as a guest. `host` picks an address of a site that has several.
 */
export function siteUrl(site: ProjectDTO, host?: string): string {
  // From an API that does not send the link yet: the site with the widget's own sign-in.
  if (!site.linkToken) return `${siteAddress(host ?? site.allowedHosts[0] ?? '', site.origins)}?${BRAND.slug}=signin`;
  const address = siteAddress(host ?? site.allowedHosts[0] ?? '', site.origins);
  // Without a page in it the link opens the first address, so a short one will do. A site that
  // is a single page (/v2.html) is named: its link may have been made with a slash after it.
  return siteLink(location.origin + BASE, site.linkToken, host || !address.endsWith('/') ? address : undefined);
}
