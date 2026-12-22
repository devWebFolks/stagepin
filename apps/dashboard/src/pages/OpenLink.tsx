import { useEffect, useState } from 'react';
import { Loader2Icon, RotateCwIcon } from 'lucide-react';
import { CLIENT_BRAND } from '@stagepin/shared/brand';
import type { OpenLinkResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { href } from '../router';
import { AuthShell } from '@/components/auth-parts';
import { Button } from '@/components/ui/button';

/**
 * The site's one link: /?review=<token>&to=<page>. The API says where to go, and lets the team
 * in under their own names. Reviewers pass through here too, so the page carries the agency's
 * brand and not the product's.
 */
export function OpenLink({ reviewToken }: { reviewToken: string }) {
  const [failed, setFailed] = useState<'gone' | 'retry' | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    document.title = CLIENT_BRAND.name;
    setFailed(null);
    const to = new URLSearchParams(location.search).get('to');
    api<OpenLinkResponse>('POST', '/open-link', { reviewToken, ...(to ? { to } : {}) })
      // Replaced, so that Back from the site does not lead here and forward again.
      .then(({ url }) => current && location.replace(url))
      .catch((err) => {
        if (!current) return;
        const gone = err instanceof RequestError && (err.code === 'link_revoked' || err.code === 'validation');
        setFailed(gone ? 'gone' : 'retry');
      });
    return () => {
      current = false;
    };
  }, [reviewToken, attempt]);

  const logo = <img src={href(CLIENT_BRAND.logo)} alt={CLIENT_BRAND.name} className="h-8" />;
  if (failed === 'gone') {
    return <AuthShell logo={logo} title="This link no longer works" description="Ask the person who sent it for a new one." />;
  }
  if (failed === 'retry') {
    return (
      <AuthShell logo={logo} title="The site did not open" description="Check your connection and try again.">
        <Button size="lg" className="h-11 text-base" onClick={() => setAttempt((n) => n + 1)}>
          <RotateCwIcon data-icon="inline-start" />
          Try again
        </Button>
      </AuthShell>
    );
  }
  return (
    <div className="flex min-h-dvh items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      Opening the site…
    </div>
  );
}
