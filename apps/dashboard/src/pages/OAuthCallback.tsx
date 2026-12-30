import { useEffect, useRef } from 'react';
import { Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type { ProjectNotificationsResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { navigate } from '../router';
import { errorText } from '@/lib/errors';
import { keep } from '@/lib/kept';

export type Service = 'slack' | 'vimeo';

const SERVICES: Record<Service, { name: string; done: (state: ProjectNotificationsResponse) => string }> = {
  slack: { name: 'Slack', done: ({ slack }) => `Slack connected. We said hello in ${slack.channel ?? 'the channel'}.` },
  vimeo: { name: 'Vimeo', done: () => 'Vimeo connected. Comments on your sites can now have screen recordings.' },
};

/** The site being connected. The service returns to one fixed address, in the same tab it left from. */
const siteKey = (service: Service) => `${BRAND.slug}:${service}-site`;

export function rememberSite(service: Service, projectId: string) {
  sessionStorage.setItem(siteKey(service), projectId);
}

/** A service sends people here after they allow or cancel. Finishes and returns to the site. */
export function OAuthCallback({ service }: { service: Service }) {
  const started = useRef(false);
  const { name, done } = SERVICES[service];

  useEffect(() => {
    // The code works once, and React runs effects twice in development.
    if (started.current) return;
    started.current = true;
    const query = new URLSearchParams(location.search);
    const code = query.get('code');
    const state = query.get('state');
    const site = sessionStorage.getItem(siteKey(service));
    sessionStorage.removeItem(siteKey(service));
    if (!site) return navigate('/', true);

    const back = () => navigate(`/projects/${site}/notifications`, true);
    // Cancelled on the service's screen: nothing to report.
    if (!code || !state) return back();
    api<ProjectNotificationsResponse>('POST', `/projects/${site}/notifications/${service}/oauth`, { code, state })
      .then((state) => {
        keep(`/projects/${site}/notifications`, state);
        toast.success(done(state));
      })
      .catch((err) => toast.error(errorText(err, `Could not connect ${name}. Try again.`), { duration: 10_000 }))
      .finally(back);
  }, []);

  return (
    <div className="flex min-h-dvh items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      Connecting {name}…
    </div>
  );
}
