// Apart from the schemas, which bring a validator with them that the widget has no room for.

/** 'member' works on comments; 'full' also changes the setup and the people, all but archiving and deleting the site. */
export type ProjectRole = 'owner' | 'full' | 'member';

/** Whether someone may change the site's setup and its people. */
export const canManage = (role: ProjectRole) => role !== 'member';

/** The roles as people read them. */
export const ROLE_NAMES: Record<ProjectRole, string> = { owner: 'owner', full: 'full access', member: 'member' };
