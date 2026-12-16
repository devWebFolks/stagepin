import type { Written } from './write-field';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CommentDTO, InReviewDTO } from '@stagepin/shared/schemas';
import { imagesOf } from '@stagepin/shared/attachments';
import { pageLabel } from '@stagepin/shared/page';
import { Avatar } from './avatar';
import { useFocusTrap } from './focus';
import { exactTime, relativeTime } from './util';
import type { GuestProfile } from './session';

export type Tab = 'active' | 'resolved';
export type Scope = 'page' | 'all';
export type PlacementStatus = 'visible' | 'hidden' | 'detached' | 'elsewhere';

export type CardActions = {
  select: (c: CommentDTO) => void;
  /** Outlines the comment's element on the page while its card is pointed at or focused. */
  highlight: (c: CommentDTO | null) => void;
  setStatus: (c: CommentDTO, status: 'open' | 'resolved') => Promise<void>;
  /** Members only: an open comment is done and waits for the client's check, or not yet. */
  setInReview: (c: CommentDTO, on: boolean) => Promise<void>;
  editBody: (id: string, body: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** `profile` is set when a guest gives their name and email with this reply. */
  reply: (c: CommentDTO, written: Written, profile?: GuestProfile) => Promise<void>;
  /** One of the comment's attachments, by its path. */
  loadImage: (id: string, path: string) => Promise<Blob>;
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
  selectedId: string | null;
  statusOf: (c: CommentDTO) => PlacementStatus;
  actions: CardActions;
  onTab: (tab: Tab) => void;
  onScope: (scope: Scope) => void;
  onClose: () => void;
  /** On its way out: only a picture. */
  leaving: boolean;
  loading: boolean;
};

export function Panel(props: PanelProps) {
  const { comments, tab, scope, counts, selectedId, onTab, onScope, onClose } = props;
  const ref = useRef<HTMLElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <aside ref={ref} class={`panel${props.leaving ? ' leaving' : ''}`} aria-label="Comments" tabIndex={-1} inert={props.leaving}>
      <header>
        <div class="tabs" role="tablist" aria-label="Status">
          <button type="button" role="tab" aria-selected={tab === 'active'} onClick={() => onTab('active')}>
            Active <span class="count">{counts.active}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'resolved'} onClick={() => onTab('resolved')}>
            Resolved <span class="count">{counts.resolved}</span>
          </button>
        </div>
        <select
          class="pages"
          aria-label="Pages"
          value={scope}
          onChange={(e) => onScope(e.currentTarget.value === 'all' ? 'all' : 'page')}
        >
          <option value="page">This page</option>
          <option value="all">All pages</option>
        </select>
        <button type="button" class="btn icon" aria-label="Close comments panel" title="Hide comments" onClick={onClose}>
          ×
        </button>
      </header>
      {props.loading ? (
        <p class="empty">Loading…</p>
      ) : comments.length === 0 ? (
        <p class="empty">{tab === 'active' ? 'No open comments.' : 'No resolved comments.'}</p>
      ) : (
        <ol onKeyDown={stepCards}>
          {comments.map((c) => (
            <li key={c.id}>
              <CommentCard
                comment={c}
                selected={c.id === selectedId}
                status={props.statusOf(c)}
                showPage={scope === 'all'}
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
  /** In the list of all pages each card names its page. */
  showPage: boolean;
  actions: CardActions;
};

/** Up and down arrows move between the cards. */
function stepCards(e: KeyboardEvent) {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  const list = e.currentTarget;
  if (step === 0 || !(list instanceof HTMLElement) || !(e.target instanceof Element)) return;
  const cards = Array.from(list.querySelectorAll<HTMLElement>('.select'));
  const at = cards.findIndex((card) => card.closest('li')?.contains(e.target as Element));
  const next = cards[at + step];
  if (at < 0 || !next) return;
  e.preventDefault();
  next.focus();
}

/** The first image added to the comment in small, loaded when the card scrolls into view. */
function Thumb({ comment, load }: { comment: CommentDTO; load: CardActions['loadImage'] }) {
  const { id } = comment;
  const list = imagesOf(comment);
  const path = list[0]?.path;
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current || !path) return;
    let alive = true;
    let objectUrl: string | null = null;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      load(id, path)
        .then((blob) => {
          if (!alive) return;
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        })
        .catch(() => undefined); // the empty frame stays
    });
    observer.observe(ref.current);
    return () => {
      alive = false;
      observer.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, path]);
  if (!path) return null;
  return (
    <span ref={ref} class="thumb-shot" title={list.length === 1 ? '1 image' : `${list.length} images`}>
      {url && <img src={url} alt="" />}
      {list.length > 1 && <span class="more">+{list.length - 1}</span>}
    </span>
  );
}

/** "In review by Alex · 2h ago": the team is done with it and the client is to check. */
export function InReviewLine({ mark }: { mark: InReviewDTO }) {
  return (
    <span class="in-review" title={`Done by the team, waiting for a check. ${exactTime(mark.at)}`}>
      <EyeIcon size={13} />
      <span>
        In review by {mark.name} · {relativeTime(mark.at)}
      </span>
    </span>
  );
}

export function EyeIcon({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">
      <path d="M1.5 8S3.9 3.6 8 3.6 14.5 8 14.5 8 12.1 12.4 8 12.4 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </svg>
  );
}

/**
 * A compact list entry: who and when, then up to three lines of the comment, then its
 * screenshot and replies. Clicking it goes to the comment and opens its thread.
 */
function CommentCard({ comment: c, selected, status, showPage, actions }: CardProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const replies = c.replies.length;
  return (
    <article ref={ref} class={`card${selected ? ' selected' : ''}`} aria-label={`Comment ${c.number}`} data-comment-number={c.number}>
      <button
        type="button"
        class="select"
        onClick={() => actions.select(c)}
        onMouseEnter={() => actions.highlight(c)}
        onMouseLeave={() => actions.highlight(null)}
        onFocus={() => actions.highlight(c)}
        onBlur={() => actions.highlight(null)}
        aria-label={`Show comment ${c.number} on the page`}
      >
        <span class="who">
          <Avatar name={c.authorName} src={c.authorAvatar} />
          <span class="author">{c.authorName}</span>
          <span class="time" title={exactTime(c.createdAt)}>
            {relativeTime(c.createdAt)}
          </span>
        </span>
        <span class="excerpt">{c.body}</span>
        {status === 'hidden' && (
          <span class="badge" title="The element is on the page but not shown right now, for example in an inactive slide or at this screen size. Click the comment to go to its section.">
            Hidden right now
          </span>
        )}
        {status === 'detached' && <span class="badge">Location not found</span>}
        {c.inReview && <InReviewLine mark={c.inReview} />}
        {c.status === 'resolved' && c.resolvedBy && (
          <span class="resolved-by" title={c.resolvedAt ? exactTime(c.resolvedAt) : undefined}>
            Resolved by {c.resolvedBy.name}
            {c.resolvedAt && ` · ${relativeTime(c.resolvedAt)}`}
          </span>
        )}
        <span class="foot">
          <Thumb comment={c} load={actions.loadImage} />
          <span class="meta">
            <span>#{c.number}</span>
            {showPage && <span class="where">{pageLabel(c.pagePath)}</span>}
            {replies > 0 && <span class="replies-link">{replies === 1 ? '1 reply' : `${replies} replies`}</span>}
          </span>
        </span>
      </button>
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
    </article>
  );
}
