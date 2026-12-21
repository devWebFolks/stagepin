// Single source of truth for the product name. A rename should only touch this file
// and the env-driven domains.
export const BRAND = {
  name: 'Stagepin',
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
  contact: 'stagepin@olexlebid.de',
  updated: '21 December 2026',
} as const;
