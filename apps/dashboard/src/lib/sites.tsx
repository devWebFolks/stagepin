import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RETURN_GAP_MS } from '@stagepin/shared/live';
import { FREE_LIMITS } from '@stagepin/shared/plans';
import type { ProjectDTO, ProjectsResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { errorText } from '@/lib/errors';
import { useLive } from '@/lib/live';

/** The list only sums up the sites, so it may lag a little; coming back to the tab still refreshes it at once. */
const LIST_EVERY_MS = 60_000;

/** What the open site's comments say, so that the sidebar does not wait for the list. */
export type SiteCounts = { openComments: number; unread: number };

type Sites = {
  /** Null until the first answer. Archived sites are in here too. */
  sites: ProjectDTO[] | null;
  /** This installation can take a site as an archive. */
  hosting: boolean;
  /** The person's own sites are on the Free plan. */
  free: boolean;
  /** Free has room for one site, and it is taken: another cannot be added or restored. */
  full: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /** The list is recent enough to open a site from it without asking for the site as well. */
  isFresh: () => boolean;
  /** Shows a site as a page just got or changed it, also a new one, without asking for the list again. */
  put: (site: ProjectDTO) => void;
  setCounts: (id: string, counts: SiteCounts) => void;
};

const SitesContext = createContext<Sites | null>(null);

export function useSites(): Sites {
  const value = useContext(SitesContext);
  if (!value) throw new Error('useSites needs a SitesProvider');
  return value;
}

/**
 * The sites of the signed-in person, shared by the sidebar and the pages. `live` keeps the
 * list up to date while it is on screen; an open site refreshes its own data.
 */
export function SitesProvider({ live, children }: { live: boolean; children: ReactNode }) {
  const [sites, setSites] = useState<ProjectDTO[] | null>(null);
  const [hosting, setHosting] = useState(false);
  const [free, setFree] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** When the list was last asked for and answered. */
  const loadedAt = useRef(0);
  const isFresh = useCallback(() => Date.now() - loadedAt.current < LIST_EVERY_MS, []);

  const show = useCallback((answer: ProjectsResponse, asked: number) => {
    loadedAt.current = asked;
    setSites(answer.projects);
    setHosting(answer.hosting === true);
    setFree(answer.plan === 'free');
    setError(null);
  }, []);
  const reload = useCallback(async () => {
    const asked = Date.now();
    try {
      show(await api<ProjectsResponse>('GET', '/projects'), asked);
    } catch (err) {
      setError(errorText(err, 'Could not load your sites'));
    }
  }, [show]);

  // Once at the start, and on the way back from a site to a list that is no longer fresh.
  useEffect(() => {
    if (!loadedAt.current || (live && Date.now() - loadedAt.current >= RETURN_GAP_MS)) void reload();
  }, [live, reload]);
  useLive(async () => {
    const asked = Date.now();
    const answer = await api<ProjectsResponse>('GET', '/projects');
    return () => show(answer, asked);
  }, live, LIST_EVERY_MS);

  const put = useCallback((site: ProjectDTO) => setSites((all) => all && (all.some((s) => s.id === site.id) ? all.map((s) => (s.id === site.id ? site : s)) : [site, ...all])), []);
  const setCounts = useCallback(
    (id: string, counts: SiteCounts) =>
      setSites((all) =>
        all?.some((s) => s.id === id && (s.openComments !== counts.openComments || s.unread !== counts.unread)) ? all.map((s) => (s.id === id ? { ...s, ...counts } : s)) : all,
      ),
    [],
  );

  const full = free && (sites ?? []).filter((s) => s.role === 'owner' && !s.archivedAt).length >= FREE_LIMITS.sites;
  const value = useMemo(() => ({ sites, hosting, free, full, error, reload, isFresh, put, setCounts }), [sites, hosting, free, full, error, reload, isFresh, put, setCounts]);
  return <SitesContext value={value}>{children}</SitesContext>;
}
