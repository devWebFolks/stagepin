import { useEffect, useRef } from 'preact/hooks';
import { contextBadge } from '@stagepin/shared/context';
import type { CommentDTO } from '@stagepin/shared/schemas';
import { Avatar } from './avatar';
import { useFocusTrap } from './focus';
import { relativeTime } from './util';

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
  /** Starts loading what a shareable link needs, so that copying can happen within the click. */
  prepareLink: () => void;
  /** A link that gives the widget to whoever opens it and lands on the comment. */
  linkTo: (c: CommentDTO) => string;
};

type PanelProps = {
  comments: CommentDTO[];
  tab: Tab;
  scope: Scope;
  counts: { active: number; resolved: number };
  isMember: boolean;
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
        <button type="button" class="btn icon" aria-label="Close comments panel" title="Hide comments" onClick={onClose}>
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
                isMember={props.isMember}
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
  isMember: boolean;
  actions: CardActions;
};

/** People in the thread, the author first, each once. */
function participants(c: CommentDTO): string[] {
  return [...new Set([c.authorName, ...c.replies.map((r) => r.authorName)])];
}

/**
 * A compact list entry: who, where, when, on what device, and up to three lines of the
 * comment. Clicking it goes to the comment and opens its thread next to the pin.
 */
function CommentCard({ comment: c, selected, status, isMember, actions }: CardProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const people = participants(c);
  const replies = c.replies.length;
  return (
    <article ref={ref} class={`card${selected ? ' selected' : ''}`} aria-label={`Comment ${c.number}`} data-comment-number={c.number}>
      <button type="button" class="select" onClick={() => actions.select(c)} aria-label={`Show comment ${c.number} on the page`}>
        <span class="avatars">
          {people.slice(0, 3).map((name) => (
            <Avatar key={name} name={name} />
          ))}
          {people.length > 3 && <span class="more">+{people.length - 3}</span>}
        </span>
        <span class="where">
          #{c.number} · {c.pagePath}
        </span>
        <span class="who">
          <span class="author">{c.authorName}</span> <span class="time">{relativeTime(c.createdAt)}</span>
        </span>
        {c.context && <span class="device">{contextBadge(c.context)}</span>}
        <span class="excerpt">{c.body}</span>
        {status === 'hidden' && (
          <span class="badge" title="The element is on the page but not shown right now, for example in an inactive slide or at this screen size. Click the comment to go to its section.">
            Hidden right now
          </span>
        )}
        {status === 'detached' && <span class="badge">Location not found</span>}
        {(replies > 0 || c.hasScreenshot) && (
          <span class="foot">
            {replies > 0 && <span class="replies-link">{replies === 1 ? '1 reply' : `${replies} replies`}</span>}
            {c.hasScreenshot && <span class="has-shot">Screenshot</span>}
          </span>
        )}
      </button>
      {isMember && (
        <button
          type="button"
          class={`tool resolve${c.status === 'resolved' ? ' on' : ''}`}
          aria-label={`${c.status === 'open' ? 'Resolve' : 'Reopen'} comment ${c.number}`}
          title={c.status === 'open' ? 'Mark as resolved' : 'Reopen'}
          onClick={() => void actions.setStatus(c, c.status === 'open' ? 'resolved' : 'open').catch(() => undefined)}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3">
            <circle cx="8" cy="8" r="6.3" />
            <path d="M5.2 8.2l2 2 3.6-4" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      )}
    </article>
  );
}
