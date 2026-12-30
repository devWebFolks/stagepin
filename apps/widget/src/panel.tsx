import { CloseIcon, DoneIcon, line, ResolveIcon, WorkIcon } from './icons';
import type { Written } from './write-field';
import { useEffect, useRef } from 'preact/hooks';
import type { CommentDTO, CommentReplyDTO } from '@stagepin/shared/schemas';
import { statusOf, type CommentFilters } from '@stagepin/shared/comment-list';
import { screenKind, viewportLabel } from '@stagepin/shared/context';
import { pageLabel } from '@stagepin/shared/page';
import { clock } from '@stagepin/shared/recordings';
import { Avatar } from './avatar';
import { useFocusTrap } from './focus';
import { ListTools } from './list-tools';
import { exactTime, relativeTime } from './util';
import type { GuestProfile } from './session';

export type PlacementStatus = 'visible' | 'hidden' | 'detached' | 'elsewhere';

export type CardActions = {
  select: (c: CommentDTO) => void;
  /** Outlines the comment's element on the page while its card is pointed at or focused. */
  highlight: (c: CommentDTO | null) => void;
  setStatus: (c: CommentDTO, status: 'open' | 'resolved') => Promise<void>;
  /** Members only: someone is on an open comment, or not yet. */
  setInReview: (c: CommentDTO, on: boolean) => Promise<void>;
  editBody: (id: string, body: string) => Promise<void>;
  /** Asks first, then deletes the comment or the reply for good. */
  remove: (target: CommentDTO | CommentReplyDTO) => void;
  /** `profile` is set when a guest gives their name and email with this reply. */
  reply: (c: CommentDTO, written: Written, profile?: GuestProfile) => Promise<void>;
  /** One of the comment's pictures, by its path. */
  loadImage: (id: string, path: string) => Promise<Blob>;
  /** One of its other files. */
  loadFile: (id: string, path: string) => Promise<Blob>;
  /** Starts loading what a shareable link needs, so that copying can happen within the click. */
  prepareLink: () => void;
  /** A link that gives the widget to whoever opens it and lands on the comment. */
  linkTo: (c: CommentDTO) => string;
};

type PanelProps = {
  comments: CommentDTO[];
  /** How many comments each tab has, with the search and the other filters. */
  counts: Record<CommentFilters['status'], number>;
  /** Unread threads on pages the list does not cover. */
  unreadElsewhere: number;
  query: string;
  filters: CommentFilters;
  selectedId: string | null;
  statusOf: (c: CommentDTO) => PlacementStatus;
  actions: CardActions;
  onQuery: (query: string) => void;
  onFilters: (filters: CommentFilters) => void;
  /** Null when there is nothing unread. */
  onReadAll: (() => void) | null;
  onClose: () => void;
  /** On its way out: only a picture. */
  leaving: boolean;
  loading: boolean;
};

export function Panel(props: PanelProps) {
  const { comments, query, filters, selectedId, onClose } = props;
  const ref = useRef<HTMLElement>(null);
  // Not the search field: that would bring up the keyboard on a phone.
  useFocusTrap(ref, { initial: 'container', onEscape: onClose });
  return (
    <aside ref={ref} class={`panel${props.leaving ? ' leaving' : ''}`} aria-label="Comments" tabIndex={-1} inert={props.leaving}>
      <header>
        <div class="head-row title">
          <h2>Comments</h2>
          <button type="button" class="tool" aria-label="Close comments panel" title="Hide comments" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div class="head-row">
          <ListTools query={query} filters={filters} onQuery={props.onQuery} onFilters={props.onFilters} onReadAll={props.onReadAll} />
        </div>
        <div class="tabs" role="group" aria-label="Status">
          {TABS.map(([status, label]) => (
            <button key={status} type="button" aria-pressed={filters.status === status} onClick={() => props.onFilters({ ...filters, status })}>
              {label}
              {!props.loading && <span class="count">{props.counts[status]}</span>}
            </button>
          ))}
        </div>
      </header>
      {filters.page && props.unreadElsewhere > 0 && (
        <button type="button" class="elsewhere" onClick={() => props.onFilters({ ...filters, page: false, status: 'all' })}>
          <span class="new-dot" />
          {props.unreadElsewhere} unread on other pages
        </button>
      )}
      {props.loading ? (
        <p class="empty">Loading…</p>
      ) : comments.length === 0 ? (
        <div class="empty" role="status">
          <p>{emptyText(query, filters)}</p>
          {filters.page && (
            <button type="button" class="btn small" onClick={() => props.onFilters({ ...filters, page: false })}>
              Show all pages
            </button>
          )}
        </div>
      ) : (
        <ol onKeyDown={stepCards}>
          {comments.map((c) => (
            <li key={c.id}>
              <CommentCard
                comment={c}
                selected={c.id === selectedId}
                status={props.statusOf(c)}
                actions={props.actions}
              />
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

const TABS = [
  ['all', 'All'],
  ['open', 'Open'],
  ['resolved', 'Resolved'],
] as const;

function emptyText(query: string, { mine, status, page }: CommentFilters): string {
  const what = query.trim() ? `Nothing found for “${query.trim()}”` : mine ? 'No comments with you' : status === 'all' ? 'No comments' : `No ${status} comments`;
  return `${what}${page ? ' on this page' : ''}.`;
}

type CardProps = {
  comment: CommentDTO;
  selected: boolean;
  status: PlacementStatus;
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

/** "2 replies  3 images": what there is to open in the thread. The automatic screenshot is not counted. */
export function Extras({ comment }: { comment: CommentDTO }) {
  const replies = comment.replies.length;
  const images = [comment, ...comment.replies].reduce((sum, c) => sum + (c.imageCount ?? 0), 0);
  const files = [comment, ...comment.replies].reduce((sum, c) => sum + (c.files?.length ?? 0), 0);
  if (replies + images + files === 0 && !comment.video) return null;
  return (
    <span class="extras">
      {comment.video && <span>Video {clock(comment.video.seconds)}</span>}
      {replies > 0 && (
        <span>
          {replies === 1 ? '1 reply' : `${replies} replies`}
          {!!comment.newReplies && <span class="new"> · {comment.newReplies} new</span>}
        </span>
      )}
      {images > 0 && <span>{images === 1 ? '1 image' : `${images} images`}</span>}
      {files > 0 && <span>{files === 1 ? '1 file' : `${files} files`}</span>}
    </span>
  );
}

/** "Mobile" or "Tablet" beside the time, when the comment is about the page on a small screen. */
export function ScreenMark({ comment: { context } }: { comment: CommentDTO }) {
  const kind = context && screenKind(context.deviceType, context.viewport.w);
  if (!kind || kind === 'desktop') return null;
  return (
    <span class="screen-mark" title={viewportLabel(context)}>
      <svg {...line} width={13} height={13}>
        {kind === 'mobile' ? <rect x="4" y="1.5" width="8" height="13" rx="1.8" /> : <rect x="2.5" y="1.5" width="11" height="13" rx="1.8" />}
        <path d="M7.4 12h1.2" />
      </svg>
      {kind === 'mobile' ? 'Mobile' : 'Tablet'}
    </span>
  );
}

/** For screen readers, after the comment's name: ", unread, in work". */
export const spokenState = (c: CommentDTO): string => {
  const status = statusOf(c);
  return `${c.unread ? ', unread' : ''}${status === 'work' ? ', in work' : status === 'resolved' ? ', resolved' : ''}`;
};

/** The status in the card's corner. Open is the normal one, so it shows nothing. Who and when is in the thread. */
function StatusMark({ comment: c }: { comment: CommentDTO }) {
  if (c.status === 'resolved') {
    return (
      <span class="state" title="Resolved">
        <DoneIcon />
      </span>
    );
  }
  return c.inReview ? (
    <span class="state work" title="In work">
      <WorkIcon />
    </span>
  ) : null;
}

/**
 * A list entry laid out as in Figma, everything along the left edge: the avatar, the number and the page,
 * who and when, up to three lines of the comment, its replies and images. The status is in the corner.
 * Clicking it goes to the comment and opens its thread.
 */
function CommentCard({ comment: c, selected, status, actions }: CardProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <article ref={ref} class={`card${selected ? ' selected' : ''}${c.unread ? ' unread' : ''}${c.status === 'resolved' ? ' done' : ''}`} aria-label={`Comment ${c.number}`} data-comment-number={c.number}>
      <button
        type="button"
        class="select"
        onClick={() => actions.select(c)}
        onMouseEnter={() => actions.highlight(c)}
        onMouseLeave={() => actions.highlight(null)}
        onFocus={() => actions.highlight(c)}
        onBlur={() => actions.highlight(null)}
        aria-label={`Show comment ${c.number} on the page${spokenState(c)}`}
      >
        <span class="face">
          <Avatar name={c.authorName} src={c.authorAvatar} />
          {c.unread && <span class="new-dot" title="Unread" />}
        </span>
        <span class="meta">
          #{c.number} · {pageLabel(c.pagePath)}
        </span>
        <span class="who">
          <span class="author">{c.authorName}</span>
          <span class="time" title={exactTime(c.createdAt)}>
            {relativeTime(c.createdAt)}
          </span>
          <ScreenMark comment={c} />
        </span>
        <span class="excerpt">{c.body}</span>
        <Extras comment={c} />
        {status === 'detached' && <span class="badge">Can't find this spot on the page</span>}
        <StatusMark comment={c} />
      </button>
      {c.status === 'open' && (
        <button
          type="button"
          class="tool resolve"
          aria-label={`Resolve comment ${c.number}`}
          title="Mark as resolved"
          onClick={() => void actions.setStatus(c, 'resolved').catch(() => undefined)}
        >
          <ResolveIcon />
        </button>
      )}
    </article>
  );
}
