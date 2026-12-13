import { createContext, useContext } from 'react';
import type { MeResponse } from '@stagepin/shared/schemas';

/** The signed-in member, for pages that greet them or link with their name. */
export const MeContext = createContext<MeResponse | null>(null);

export function useMe(): MeResponse | null {
  return useContext(MeContext);
}

/** The name a member is shown under: the profile name, else the part of the email before @. */
export function memberName(me: MeResponse): string {
  return me.user.displayName || me.user.email.split('@')[0] || me.user.email;
}
