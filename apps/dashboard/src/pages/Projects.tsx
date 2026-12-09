import { useEffect, useState, type FormEvent } from 'react';
import type { ProjectDTO, ProjectResponse, ProjectsResponse } from '@stagepin/shared/schemas';
import { api, RequestError } from '../api';
import { navigate } from '../router';

export function Projects() {
  const [projects, setProjects] = useState<ProjectDTO[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    api<ProjectsResponse>('GET', '/projects')
      .then((d) => setProjects(d.projects))
      .catch(() => setError('Could not load projects'));

  useEffect(() => {
    void load();
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const { project } = await api<ProjectResponse>('POST', '/projects', { name });
      setName('');
      navigate(`/projects/${project.id}`);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not create the project');
    }
  };

  const rename = async (project: ProjectDTO) => {
    const next = window.prompt('Project name', project.name)?.trim();
    if (!next || next === project.name) return;
    await api('PATCH', `/projects/${project.id}`, { name: next }).catch(() => setError('Could not rename'));
    await load();
  };

  const archive = async (project: ProjectDTO) => {
    if (!window.confirm(`Archive ${project.name}? The widget stops loading on its staging hosts.`)) return;
    await api('PATCH', `/projects/${project.id}`, { archived: true }).catch(() => setError('Could not archive'));
    await load();
  };

  return (
    <section>
      <h1>Projects</h1>
      <form onSubmit={create} className="inline">
        <label>
          New project
          <input required maxLength={120} placeholder="Acme website" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" className="primary">
          Create
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {projects === null ? (
        <p className="muted">Loading…</p>
      ) : projects.length === 0 ? (
        <p className="muted">No projects yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Staging hosts</th>
              <th>Open comments</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} className={p.archivedAt ? 'archived' : undefined}>
                <td>
                  <a
                    href={`/projects/${p.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/projects/${p.id}`);
                    }}
                  >
                    {p.name}
                  </a>
                  {p.archivedAt && <span className="tag">Archived</span>}
                </td>
                <td>{p.allowedHosts.join(', ') || <span className="muted">None</span>}</td>
                <td>{p.openComments}</td>
                <td className="actions">
                  <button type="button" className="link" onClick={() => rename(p)}>
                    Rename
                  </button>
                  {!p.archivedAt && (
                    <button type="button" className="link" onClick={() => archive(p)}>
                      Archive
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
