import { initial } from './initial';
import { useEffect, useRef, useState } from 'preact/hooks';
import { browserLabel, contextBadge, deviceLabel, osLabel, viewportLabel } from '@stagepin/shared/context';
import type { CommentDTO, CommentReplyDTO } from '@stagepin/shared/schemas';
import { useFocusTrap } from './focus';
import { errorMessage, relativeTime } from './util';

export type Tab = 'active' | 'resolved';
export type Scope = 'page' | 'all';
export type PlacementStatus = 'visible' | 'hidden' | 'detached' | 'elsewhere';

export type CardActions = {
  select: (c: CommentDTO) => void;
  setStatus: (c: CommentDTO, status: 'open' | 'resolved') => Promise<void>;
  editBody: (id: string, body: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  reply: (c: CommentDTO, body: string, name?: string) => Promise<void>;
  screenshot: (id: string) => Promise<Blob>;
};

type PanelProps = {
  comments: CommentDTO[];
  tab: Tab;
  scope: Scope;
  counts: { active: number; resolved: number };
  isMember: boolean;
  needsName: boolean;
  selectedId: string | null;
  statusOf: (c: CommentDTO) => PlacementStatus;
  actions: CardActions;
  onTab: (tab: Tab) => void;
  onScope: (scope: Scope) => void;
  onClose: () => void;
  loading: boolean;
};

export function Panel(props: PanelProps) {
  const { comments, tab, scope, counts, selectedId, onTab, onScope, onClose } = props;
  const ref = useRef<HTMLElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <aside ref={ref} class="panel" aria-label="Comments" tabIndex={-1}>
      <header>
        <div class="tabs" role="tablist" aria-label="Status">
          <button type="button" role="tab" aria-selected={tab === 'active'} onClick={() => onTab('active')}>
            Active <span class="count">{counts.active}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'resolved'} onClick={() => onTab('resolved')}>
            Resolved <span class="count">{counts.resolved}</span>
          </button>
        </div>
        <button type="button" class="btn icon" aria-label="Close comments panel" onClick={onClose}>
          ×
        </button>
      </header>
      <div class="scope" role="group" aria-label="Pages">
        <button type="button" aria-pressed={scope === 'page'} onClick={() => onScope('page')}>
          This page
        </button>
        <button type="button" aria-pressed={scope === 'all'} onClick={() => onScope('all')}>
          All pages
        </button>
      </div>
      {props.loading ? (
        <p class="empty">Loading…</p>
      ) : comments.length === 0 ? (
        <p class="empty">{tab === 'active' ? 'No open comments.' : 'No resolved comments.'}</p>
      ) : (
        <ol>
          {comments.map((c) => (
            <li key={c.id}>
              <CommentCard
                comment={c}
                selected={c.id === selectedId}
                status={props.statusOf(c)}
                showPage={scope === 'all'}
                isMember={props.isMember}
                needsName={props.needsName}
                actions={props.actions}
              />
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

type CardProps = {
  comment: CommentDTO;
  selected: boolean;
  status: PlacementStatus;
  showPage: boolean;
  isMember: boolean;
  needsName: boolean;
  actions: CardActions;
};

function Screenshot({ id, load }: { id: string; load: (id: string) => Promise<Blob> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    load(id)
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);
  if (failed) return <p class="muted small">Screenshot unavailable</p>;
  if (!url) return <div class="shot placeholder" aria-hidden="true" />;
  return (
    <>
      <button type="button" class="shot" aria-label="Open screenshot full size" onClick={() => setLarge(true)}>
        <img src={url} alt="Screenshot attached to the comment" />
      </button>
      {large && <Lightbox url={url} onClose={() => setLarge(false)} />}
    </>
  );
}

/** Full-screen view of a screenshot. Closes on Esc, the close button or a click outside the image. */
function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <div
      ref={ref}
      class="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot"
      tabIndex={-1}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <img src={url} alt="Full-size screenshot" />
      <div class="lightbox-bar">
        <a class="btn" href={url} target="_blank" rel="noopener">
          Open in new tab
        </a>
        <button type="button" class="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function Details({ comment }: { comment: CommentDTO }) {
  const ctx = comment.context;
  if (!ctx) return null;
  const rows: [string, string][] = [
    ['Viewport', viewportLabel(ctx)],
    ['Screen', `${ctx.screen.w} × ${ctx.screen.h} @${ctx.dpr}x`],
    ['Breakpoint', ctx.breakpoint],
    ['Browser', browserLabel(ctx)],
    ['OS', osLabel(ctx)],
    ['Device', `${deviceLabel(ctx)}${ctx.touch ? ', touch' : ''}`],
    ['Scroll', `${ctx.scroll.x}, ${ctx.scroll.y}`],
    ['Language', ctx.language],
  ];
  return (
    <details class="details">
      <summary>Details</summary>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function EditableBody({ body, onSave, onCancel }: { body: string; onSave: (b: string) => Promise<void>; onCancel: () => void }) {
  const [value, setValue] = useState(body);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      class="edit"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await onSave(value.trim());
        } catch (err) {
          setError(errorMessage(err, 'Could not save'));
        }
      }}
    >
      <textarea aria-label="Edit comment" maxLength={5000} value={value} onInput={(e) => setValue(e.currentTarget.value)} />
      {error && <div class="error">{error}</div>}
      <div class="row">
        <button type="button" class="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="btn primary" disabled={!value.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

function Reply({ reply, isMember, actions }: { reply: CommentReplyDTO; isMember: boolean; actions: CardActions }) {
  const [editing, setEditing] = useState(false);
  return (
    <li class="reply">
      <span class="meta">
        <span class="author">{reply.authorName}</span>
        <span>{relativeTime(reply.createdAt)}</span>
      </span>
      {editing ? (
        <EditableBody
          body={reply.body}
          onCancel={() => setEditing(false)}
          onSave={async (b) => {
            await actions.editBody(reply.id, b);
            setEditing(false);
          }}
        />
      ) : (
        <p class="body">{reply.body}</p>
      )}
      {!editing && (reply.mine || isMember) && (
        <div class="actions">
          {reply.mine && (
            <button type="button" class="link" onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
          <button
            type="button"
            class="link"
            onClick={() => {
              if (window.confirm('Delete this reply?')) void actions.remove(reply.id);
            }}
          >
            Delete
          </button>
        </div>
      )}
    </li>
  );
}

function CommentCard({ comment: c, selected, status, showPage, isMember, needsName, actions }: CardProps) {
  const [editing, setEditing] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article ref={ref} class={`card${selected ? ' selected' : ''}`} aria-label={`Comment ${c.number}`} data-comment-number={c.number}>
      <button type="button" class="select" onClick={() => actions.select(c)} aria-label={`Show comment ${c.number} on the page`}>
        <span class="meta">
          <span class={`num${c.status === 'resolved' ? ' resolved' : ''}`} aria-hidden="true">
            {initial(c.authorName)}
          </span>
          <span class="author">{c.authorName}</span>
          {/* The pin shows the author's initial; the number is what the dashboard lists. */}
          <span title={`Comment ${c.number}`}>#{c.number}</span>
          <span>{relativeTime(c.createdAt)}</span>
          {c.context && <span class="badge neutral">{contextBadge(c.context)}</span>}
        </span>
        {showPage && <span class="page">{c.pagePath}</span>}
      </button>
      {editing ? (
        <EditableBody
          body={c.body}
          onCancel={() => setEditing(false)}
          onSave={async (b) => {
            await actions.editBody(c.id, b);
            setEditing(false);
          }}
        />
      ) : (
        <p class="body">{c.body}</p>
      )}
      {status === 'hidden' && <span class="badge" title="The element is on the page but not shown right now, for example in an inactive slide or at this screen size. Click the comment to go to its section.">Hidden right now</span>}
      {status === 'detached' && <span class="badge">Location not found</span>}
      {c.hasScreenshot && <Screenshot id={c.id} load={actions.screenshot} />}

      {!editing && (
        <div class="actions">
          {isMember && (
            <button
              type="button"
              class="btn small"
              disabled={busy}
              onClick={() => run(() => actions.setStatus(c, c.status === 'open' ? 'resolved' : 'open'), 'Could not update')}
            >
              {c.status === 'open' ? 'Resolve' : 'Reopen'}
            </button>
          )}
          {c.mine && (
            <button type="button" class="link" onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
          {(c.mine || isMember) && (
            <button
              type="button"
              class="link"
              onClick={() => {
                if (window.confirm(`Delete comment ${c.number} and its replies?`)) void run(() => actions.remove(c.id), 'Could not delete');
              }}
            >
              Delete
            </button>
          )}
        </div>
      )}
      {isMember && <Details comment={c} />}

      {c.replies.length > 0 && (
        <ul class="replies">
          {c.replies.map((r) => (
            <Reply key={r.id} reply={r} isMember={isMember} actions={actions} />
          ))}
        </ul>
      )}

      <form
        class="reply-box"
        onSubmit={(e) => {
          e.preventDefault();
          const body = replyBody.trim();
          if (!body || (needsName && !name.trim())) return;
          void run(async () => {
            await actions.reply(c, body, needsName ? name.trim() : undefined);
            setReplyBody('');
          }, 'Could not send the reply');
        }}
      >
        {needsName && (
          <input
            type="text"
            aria-label="Your name"
            placeholder="Your name"
            maxLength={60}
            value={name}
            onInput={(e) => setName(e.currentTarget.value)}
          />
        )}
        <textarea
          aria-label={`Reply to comment ${c.number}`}
          placeholder="Reply"
          rows={1}
          maxLength={5000}
          value={replyBody}
          onInput={(e) => setReplyBody(e.currentTarget.value)}
        />
        <button type="submit" class="btn small" disabled={busy || !replyBody.trim() || (needsName && !name.trim())}>
          Reply
        </button>
      </form>
      {error && (
        <div class="error" role="alert">
          {error}
        </div>
      )}
    </article>
  );
}
