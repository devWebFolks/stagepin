import { BRAND } from '@stagepin/shared/brand';

export const MEMBER_TOKEN_MESSAGE = `${BRAND.slug}:member-token`;

const POPUP_FEATURES = 'popup,width=480,height=640';

/**
 * Opens the dashboard sign-in popup and resolves with a project-scoped member token.
 * Only messages from the dashboard origin and from this popup are accepted.
 */
export function openMemberSignIn(projectKey: string): Promise<string> {
  const dashboard = new URL(__DASHBOARD_URL__);
  // The dashboard may live under a base path (GitHub Pages: /<repo>/).
  const url = new URL(`${dashboard.pathname.replace(/\/$/, '')}/widget-auth`, dashboard);
  url.searchParams.set('project', projectKey);
  url.searchParams.set('origin', location.origin);

  return new Promise((resolve, reject) => {
    const popup = window.open(url.toString(), `${BRAND.slug}-signin`, POPUP_FEATURES);
    if (!popup) {
      reject(new Error('Popup blocked'));
      return;
    }
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(closedPoll);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== dashboard.origin || event.source !== popup) return;
      const data = event.data as { type?: unknown; token?: unknown } | null;
      if (data?.type !== MEMBER_TOKEN_MESSAGE || typeof data.token !== 'string') return;
      cleanup();
      resolve(data.token);
    };
    const closedPoll = setInterval(() => {
      if (!popup.closed) return;
      clearInterval(closedPoll);
      // The popup closes right after posting; give a queued message a moment to arrive.
      setTimeout(() => {
        cleanup();
        reject(new Error('Sign-in closed'));
      }, 500);
    }, 500);
    window.addEventListener('message', onMessage);
  });
}
