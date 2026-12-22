import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ProjectDTO, ProjectsResponse } from '@stagepin/shared/schemas';
import { api } from '../api';
import { errorText } from '@/lib/errors';
import { useLive } from '@/lib/live';

/** The list only sums up the sites, so it may lag a little; coming back to the tab still refreshes it at once. */
const LIST_EVERY_MS = 60_000;

type Sites = {
  /** Null until the first answer. Archived sites are in here too. */
  sites: ProjectDTO[] | null;
  error: string | null;
  reload: () => Promise<void>;
  /** Shows a site as a page just got or changed it, without asking for the list again. */
  put: (site: ProjectDTO) => void;
  setOpenComments: (id: string, count: number) => void;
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
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setSites((await api<ProjectsResponse>('GET', '/projects')).projects);
      setError(null);
    } catch (err) {
      setError(errorText(err, 'Could not load your sites'));
    }
  }, []);

  // Once at the start, and again on the way back from a site to the list.
  useEffect(() => {
    void reload();
  }, [live, reload]);
  useLive(async () => {
    const { projects } = await api<ProjectsResponse>('GET', '/projects');
    return () => {
      setSites(projects);
      setError(null);
    };
  }, live, LIST_EVERY_MS);

  const put = useCallback((site: ProjectDTO) => setSites((all) => all?.map((s) => (s.id === site.id ? site : s)) ?? null), []);
  const setOpenComments = useCallback(
    (id: string, count: number) =>
      setSites((all) => (all?.some((s) => s.id === id && s.openComments !== count) ? all.map((s) => (s.id === id ? { ...s, openComments: count } : s)) : all)),
    [],
  );

  const value = useMemo(() => ({ sites, error, reload, put, setOpenComments }), [sites, error, reload, put, setOpenComments]);
  return <SitesContext value={value}>{children}</SitesContext>;
}
