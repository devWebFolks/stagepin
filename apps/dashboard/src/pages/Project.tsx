import { useEffect, useState, type FormEvent } from 'react';
import { BRAND } from '@stagepin/shared/brand';
import type {
  CreateReviewLinkResponse,
  ProjectCommentRow,
  ProjectCommentsResponse,
  UpdateProjectCommentInput,
  InstallCheckResponse,
  ProjectDTO,
  ProjectResponse,
  ReviewLinkDTO,
  ReviewLinksResponse,
} from '@stagepin/shared/schemas';
import { normalizeHost } from '@stagepin/shared/schemas';
import { api, RequestError, WIDGET_URL } from '../api';
import { navigate } from '../router';

export type Tab = 'setup' | 'links' | 'comments';

function errorText(err: unknown, fallback: string): string {
  // Validation messages arrive as "field.path: message"; people need only the message.
  return err instanceof RequestError ? err.message.replace(/^[\w.]+: /, '') : fallback;
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

export function ProjectPage({ id, tab }: { id: string; tab: Tab }) {
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ProjectResponse>('GET', `/projects/${id}`)
      .then((d) => setProject(d.project))
      .catch((err) => setError(errorText(err, 'Could not load the project')));
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!project) return <p className="muted">Loading…</p>;

  const go = (t: Tab) => navigate(t === 'setup' ? `/projects/${id}` : `/projects/${id}/${t}`);
  return (
    <section>
      <h1>{project.name}</h1>
      <nav className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'setup'} onClick={() => go('setup')}>
          Setup
        </button>
        <button type="button" role="tab" aria-selected={tab === 'links'} onClick={() => go('links')}>
          Review links
        </button>
        <button type="button" role="tab" aria-selected={tab === 'comments'} onClick={() => go('comments')}>
          Comments
        </button>
      </nav>
      {tab === 'setup' && <Setup project={project} onChange={setProject} />}
      {tab === 'links' && <ReviewLinks project={project} />}
      {tab === 'comments' && <Comments project={project} />}
    </section>
  );
}

function Setup({ project, onChange }: { project: ProjectDTO; onChange: (p: ProjectDTO) => void }) {
  const [hosts, setHosts] = useState(project.allowedHosts);
  const [newHost, setNewHost] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkUrl, setCheckUrl] = useState(project.allowedHosts[0] ? `https://${project.allowedHosts[0]}/` : '');
  const [check, setCheck] = useState<InstallCheckResponse | null>(null);
  const [checking, setChecking] = useState(false);

  const snippet = `<script defer src="${WIDGET_URL}" data-project="${project.publicKey}"></script>`;

  const save = async (next: string[]) => {
    setError(null);
    setSaved(false);
    try {
      const { project: updated } = await api<ProjectResponse>('PATCH', `/projects/${project.id}`, { allowedHosts: next });
      setHosts(updated.allowedHosts);
      onChange(updated);
      setSaved(true);
    } catch (err) {
      setError(errorText(err, 'Could not save the hosts'));
    }
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const host = normalizeHost(newHost);
    if (!host) return;
    if (!hosts.includes(host)) await save([...hosts, host]);
    setNewHost('');
  };

  const runCheck = async (e: FormEvent) => {
    e.preventDefault();
    setCheck(null);
    setChecking(true);
    try {
      setCheck(await api<InstallCheckResponse>('POST', `/projects/${project.id}/install-check`, { url: checkUrl }));
    } catch (err) {
      setCheck({ installed: false, reason: errorText(err, 'Check failed') });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="stack">
      <h2>Staging hosts</h2>
      <p className="muted">
        Exact hostnames where the widget may run, for example <code>acme.webflow.io</code>. No wildcards. The widget
        renders nothing on any other host, including production.
      </p>
      <ul className="hosts">
        {hosts.map((h) => (
          <li key={h}>
            <code>{h}</code>
            <button type="button" className="link" aria-label={`Remove ${h}`} onClick={() => save(hosts.filter((x) => x !== h))}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="inline">
        <label>
          Add staging host
          <input value={newHost} placeholder="acme.webflow.io or https://acme.webflow.io/" onChange={(e) => setNewHost(e.target.value)} />
        </label>
        <button type="submit">Add</button>
      </form>
      {saved && <p className="ok">Saved.</p>}
      {error && <p className="error">{error}</p>}

      <h2>Embed snippet</h2>
      <p className="muted">Paste into site-wide head code and publish to staging.</p>
      <pre className="snippet">
        <code>{snippet}</code>
      </pre>
      <div>
        <CopyButton text={snippet} label="Copy snippet" />
      </div>

      <h2>Install check</h2>
      <form onSubmit={runCheck} className="inline">
        <label>
          Staging page URL
          <input type="url" required value={checkUrl} onChange={(e) => setCheckUrl(e.target.value)} />
        </label>
        <button type="submit" disabled={checking} aria-busy={checking}>
          {checking && <span className="spinner" aria-hidden="true" />}
          {checking ? 'Checking…' : 'Check'}
        </button>
      </form>
      {checking && (
        <p className="muted" role="status">
          Loading the staging page and looking for the snippet…
        </p>
      )}
      {check && (check.installed ? <p className="ok">The snippet is installed.</p> : <p className="error">{check.reason}</p>)}
    </div>
  );
}

function ReviewLinks({ project }: { project: ProjectDTO }) {
  const [links, setLinks] = useState<ReviewLinkDTO[] | null>(null);
  const [label, setLabel] = useState('');
  const [targetUrl, setTargetUrl] = useState(project.allowedHosts[0] ? `https://${project.allowedHosts[0]}/` : '');
  const [created, setCreated] = useState<CreateReviewLinkResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ReviewLinksResponse>('GET', `/projects/${project.id}/review-links`)
      .then((d) => setLinks(d.links))
      .catch((err) => setError(errorText(err, 'Could not load review links')));
  }, [project.id]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<CreateReviewLinkResponse>('POST', `/projects/${project.id}/review-links`, { label, targetUrl });
      setCreated(res);
      setLinks((prev) => [res.link, ...(prev ?? [])]);
      setLabel('');
    } catch (err) {
      setError(errorText(err, 'Could not create the link'));
    }
  };

  const revoke = async (link: ReviewLinkDTO) => {
    if (!window.confirm(`Revoke "${link.label}"? Every guest who joined through it loses access.`)) return;
    try {
      const res = await api<ReviewLinksResponse>('PATCH', `/projects/${project.id}/review-links/${link.id}`, { revoked: true });
      setLinks(res.links);
    } catch (err) {
      setError(errorText(err, 'Could not revoke the link'));
    }
  };

  return (
    <div className="stack">
      <h2>New review link</h2>
      <form onSubmit={create} className="inline">
        <label>
          Label
          <input required maxLength={120} placeholder="Client review, round 1" value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label>
          Target page URL
          <input type="url" required value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} />
        </label>
        <button type="submit" className="primary">
          Create link
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {created && (
        <div className="notice" role="status">
          <p>
            Link for <strong>{created.link.label}</strong> is ready. You can copy it again any time from the table below.
          </p>
          <pre className="snippet">
            <code data-testid="review-url">{created.url}</code>
          </pre>
          <CopyButton text={created.url} label="Copy link" />
        </div>
      )}

      <h2>Links</h2>
      {links === null ? (
        <p className="muted">Loading…</p>
      ) : links.length === 0 ? (
        <p className="muted">No review links yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Label</th>
              <th>Created</th>
              <th>Guests</th>
              <th>Status</th>
              <th>Link</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {links.map((l) => (
              <tr key={l.id}>
                <td>{l.label}</td>
                <td>{new Date(l.createdAt).toLocaleString()}</td>
                <td>
                  {l.guests.length === 0
                    ? <span className="muted">None yet</span>
                    : l.guests.map((g) => g.displayName ?? 'Unnamed guest').join(', ')}
                </td>
                <td>{l.revokedAt ? <span className="tag">Revoked</span> : 'Active'}</td>
                <td>
                  {l.url ? (
                    <CopyButton text={l.url} label="Copy link" />
                  ) : l.revokedAt ? null : (
                    <span className="muted" title="Created before links were stored. Create a new one.">
                      Not available
                    </span>
                  )}
                </td>
                <td className="actions">
                  {!l.revokedAt && (
                    <button type="button" className="link" onClick={() => revoke(l)}>
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Comments({ project }: { project: ProjectDTO }) {
  const [rows, setRows] = useState<ProjectCommentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api<ProjectCommentsResponse>('GET', `/projects/${project.id}/comments`)
      .then((d) => setRows(d.comments))
      .catch((err) => setError(errorText(err, 'Could not load comments')));
  }, [project.id]);

  const update = async (r: ProjectCommentRow, change: UpdateProjectCommentInput) => {
    setBusy(r.id);
    setError(null);
    try {
      const d = await api<ProjectCommentsResponse>('PATCH', `/projects/${project.id}/comments/${r.id}`, change);
      setRows(d.comments);
    } catch (err) {
      setError(errorText(err, 'Could not update the comment'));
    } finally {
      setBusy(null);
    }
  };

  if (rows === null) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  if (rows.length === 0) return <p className="muted">No comments yet.</p>;

  const archivedCount = rows.filter((r) => r.archivedAt).length;
  const visible = rows.filter((r) => showArchived || !r.archivedAt);
  // Each row opens the staging page at the pin; the widget scrolls to it after boot.
  // An archived comment has no pin on the site, so its row opens nothing.
  const href = (r: ProjectCommentRow) => `${r.pageUrl}#${BRAND.slug}-${r.number}`;
  return (
    <>
      {error && <p className="error">{error}</p>}
      {archivedCount > 0 && (
        <label className="check">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived (
          {archivedCount})
        </label>
      )}
      {visible.length === 0 ? (
        <p className="muted">All comments are archived.</p>
      ) : (
        <table className="comments">
          <thead>
            <tr>
              <th>#</th>
              <th>Page</th>
              <th>Author</th>
              <th>Status</th>
              <th>Viewport</th>
              <th>Browser</th>
              <th>Device</th>
              <th>Replies</th>
              <th>Date</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr
                key={r.id}
                className={r.archivedAt ? 'archived' : 'clickable'}
                onClick={r.archivedAt ? undefined : () => window.open(href(r), '_blank', 'noopener')}
              >
                <td>
                  {r.archivedAt ? (
                    r.number
                  ) : (
                    <a href={href(r)} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>
                      {r.number}
                    </a>
                  )}
                </td>
                <td>{r.pagePath}</td>
                <td>{r.authorName}</td>
                <td>
                  {r.status === 'open' ? 'Open' : <span className="tag">Resolved</span>}
                  {r.archivedAt && <span className="tag">Archived</span>}
                </td>
                <td>{r.viewport ? `${r.viewport.w} × ${r.viewport.h}` : '—'}</td>
                <td>{r.browser ?? '—'}</td>
                <td>{[r.device, r.os].filter(Boolean).join(', ') || '—'}</td>
                <td>{r.replies}</td>
                <td>{new Date(r.createdAt).toLocaleString()}</td>
                <td className="actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="link"
                    disabled={busy === r.id}
                    aria-label={`${r.status === 'open' ? 'Resolve' : 'Reopen'} comment ${r.number}`}
                    onClick={() => update(r, { status: r.status === 'open' ? 'resolved' : 'open' })}
                  >
                    {r.status === 'open' ? 'Resolve' : 'Reopen'}
                  </button>
                  <button
                    type="button"
                    className="link"
                    disabled={busy === r.id}
                    aria-label={`${r.archivedAt ? 'Restore' : 'Archive'} comment ${r.number}`}
                    onClick={() => update(r, { archived: !r.archivedAt })}
                  >
                    {r.archivedAt ? 'Restore' : 'Archive'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
