import { useEffect, useRef } from 'react';
import { Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { BRAND } from '@stagepin/shared/brand';
import type { ProjectNotificationsResponse, VideoAccountDTO } from '@stagepin/shared/schemas';
import { api } from '../api';
import { navigate } from '../router';
import { errorText } from '@/lib/errors';
import { keep } from '@/lib/kept';

type Connection<T> = {
  name: string;
  /** Under the site: what the API keeps the connection in, where it takes the code, and the section to go back to. */
  state: string;
  oauth: string;
  section: string;
  done: (state: T) => string;
};
const connection = <T,>(of: Connection<T>) => of as Connection<unknown>;

const SERVICES = {
  slack: connection<ProjectNotificationsResponse>({
    name: 'Slack',
    state: 'notifications',
    oauth: 'notifications/slack/oauth',
    section: 'notifications',
    done: ({ slack }) => `Slack connected. We said hello in ${slack.channel ?? 'the channel'}.`,
  }),
  drive: connection<VideoAccountDTO>({
    name: 'Google Drive',
    state: 'recordings',
    oauth: 'recordings/drive/oauth',
    section: 'settings',
    done: () => 'Google Drive connected. Comments on your sites can now have screen recordings.',
  }),
};
export type Service = keyof typeof SERVICES;

/** The site being connected. The service returns to one fixed address, in the same tab it left from. */
const siteKey = (service: Service) => `${BRAND.slug}:${service}-site`;

export function rememberSite(service: Service, projectId: string) {
  sessionStorage.setItem(siteKey(service), projectId);
}

/** A service sends people here after they allow or cancel. Finishes and returns to the site. */
export function OAuthCallback({ service }: { service: Service }) {
  const started = useRef(false);
  const { name, state: kept, oauth, section, done } = SERVICES[service];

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

    const back = () => navigate(`/projects/${site}/${section}`, true);
    // Cancelled on the service's screen: nothing to report.
    if (!code || !state) return back();
    api<unknown>('POST', `/projects/${site}/${oauth}`, { code, state })
      .then((next) => {
        keep(`/projects/${site}/${kept}`, next);
        toast.success(done(next));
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
