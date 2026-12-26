import { useEffect, useRef } from 'react';
import { Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type { ProjectNotificationsResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { navigate } from '../router';
import { errorText } from '@/lib/errors';
import { keep } from '@/lib/kept';

/** The site being connected. Slack returns to one fixed address, in the same tab it left from. */
const SITE_KEY = `${BRAND.slug}:slack-site`;

export function rememberSlackSite(projectId: string) {
  sessionStorage.setItem(SITE_KEY, projectId);
}

/** Slack sends people here after they pick a channel or cancel. Finishes and returns to the site. */
export function SlackCallback() {
  const started = useRef(false);

  useEffect(() => {
    // The code works once, and React runs effects twice in development.
    if (started.current) return;
    started.current = true;
    const query = new URLSearchParams(location.search);
    const code = query.get('code');
    const state = query.get('state');
    const site = sessionStorage.getItem(SITE_KEY);
    sessionStorage.removeItem(SITE_KEY);
    if (!site) return navigate('/', true);

    const back = () => navigate(`/projects/${site}/notifications`, true);
    // Cancelled on Slack's screen: nothing to report.
    if (!code || !state) return back();
    api<ProjectNotificationsResponse>('POST', `/projects/${site}/notifications/slack/oauth`, { code, state })
      .then((state) => {
        keep(`/projects/${site}/notifications`, state);
        toast.success(`Slack connected. We said hello in ${state.slack.channel ?? 'the channel'}.`);
      })
      .catch((err) => toast.error(errorText(err, 'Could not connect Slack. Try again.'), { duration: 10_000 }))
      .finally(back);
  }, []);

  return (
    <div className="flex min-h-dvh items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      Connecting Slack…
    </div>
  );
}
