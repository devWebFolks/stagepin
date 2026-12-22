import { BRAND } from '@stagepin/shared/brand';

export const MEMBER_TOKEN_MESSAGE = `${BRAND.slug}:member-token`;

const POPUP_FEATURES = 'popup,width=480,height=640';

/**
 * Opens the dashboard sign-in popup and resolves with a project-scoped member token.
 * Only messages from the dashboard origin and from this popup are accepted.
 */
export type MemberSignIn = { token: string; displayName?: string; avatarUrl?: string | null };

export function openMemberSignIn(projectKey: string): Promise<MemberSignIn> {
  const dashboard = new URL(__DASHBOARD_URL__);
  // The dashboard may live under a base path (GitHub Pages: /<repo>/).
  const url = new URL(`${dashboard.pathname.replace(/\/$/, '')}/widget-auth`, dashboard);
  url.searchParams.set('project', projectKey);
  url.searchParams.set('origin', location.origin);

  return new Promise((resolve, reject) => {
    const popup = window.open(url.toString(), `${BRAND.slug}-signin`, POPUP_FEATURES);
    if (!popup) {
      reject(new Error('Allow pop-ups for this site to sign in.'));
      return;
    }
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(closedPoll);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== dashboard.origin || event.source !== popup) return;
      const data = event.data as { type?: unknown; token?: unknown; displayName?: unknown; avatarUrl?: unknown } | null;
      if (data?.type !== MEMBER_TOKEN_MESSAGE || typeof data.token !== 'string') return;
      cleanup();
      const result: MemberSignIn = { token: data.token };
      if (typeof data.displayName === 'string' && data.displayName) result.displayName = data.displayName;
      if (typeof data.avatarUrl === 'string' && data.avatarUrl.startsWith('/v1/avatars/')) result.avatarUrl = data.avatarUrl;
      resolve(result);
    };
    const closedPoll = setInterval(() => {
      if (!popup.closed) return;
      clearInterval(closedPoll);
      // The popup closes right after posting; give a queued message a moment to arrive.
      setTimeout(() => {
        cleanup();
        reject(new Error('Sign-in did not finish. Try again.'));
      }, 500);
    }, 500);
    window.addEventListener('message', onMessage);
  });
}
