export type Plan = 'free' | 'unlimited';

/** What the Free plan allows. Everything not named here has no limit on it. */
export const FREE_LIMITS = { sites: 1, people: 3, bytes: 100 * 1024 * 1024 } as const;
