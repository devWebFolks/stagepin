// Single source of truth for the product name.
export const BRAND = {
  name: 'bitmorepop',
  /**
   * The first name of the product. It stays: it is in links people already have (?stagepin=,
   * #stagepin-12), in what browsers keep (sessions, drafts), and in the talk between the widget,
   * the extension and the dashboard, which are not updated at the same moment.
   */
  slug: 'stagepin',
} as const;

// Whose brand a client sees on the site they review: the agency's, not the product's.
// One agency for now; with white label this becomes a setting of the workspace.
export const CLIENT_BRAND = {
  name: 'WebFolks',
  /** Served next to the dashboard, from apps/dashboard/public. Made for a white background. */
  logo: '/brand/webfolks.svg',
} as const;

// Who runs the service, for the Terms and the Privacy policy. The contact address must
// receive mail: people use it for privacy requests.
export const LEGAL = {
  operator: 'WebFolks',
  contact: 'hi@webfolks.io',
  updated: '31 December 2026',
} as const;
