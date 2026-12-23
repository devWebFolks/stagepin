import type { Written } from './write-field';
import { useEffect, useRef } from 'preact/hooks';
import type { CommentDTO, CommentReplyDTO } from '@stagepin/shared/schemas';
import type { CommentFilters } from '@stagepin/shared/comment-list';
import { screenKind, viewportLabel } from '@stagepin/shared/context';
import { pageLabel } from '@stagepin/shared/page';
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
  /** Members only: an open comment is done and waits for the client's check, or not yet. */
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
  /** Every comment on the page, or on the site when the list covers it, whatever its status. */
  total: number;
  query: string;
  filters: CommentFilters;
  selectedId: string | null;
  statusOf: (c: CommentDTO) => PlacementStatus;
  actions: CardActions;
  onQuery: (query: string) => void;
  onFilters: (filters: CommentFilters) => void;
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
          {!props.loading && props.total > 0 && (
            <span class="count" title={`${props.total} in total${filters.page ? ' on this page' : ''}`}>
              {props.total}
            </span>
          )}
          <button type="button" class="tool" aria-label="Close comments panel" title="Hide comments" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
            </svg>
          </button>
        </div>
        <div class="head-row">
          <ListTools query={query} filters={filters} onQuery={props.onQuery} onFilters={props.onFilters} />
        </div>
      </header>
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

function emptyText(query: string, { mine, resolved, page }: CommentFilters): string {
  const what = query.trim() ? `Nothing found for “${query.trim()}”` : mine ? 'No comments with you' : resolved ? 'No comments' : 'No open comments';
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
  if (replies + images + files === 0) return null;
  return (
    <span class="extras">
      {replies > 0 && <span>{replies === 1 ? '1 reply' : `${replies} replies`}</span>}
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
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
        {kind === 'mobile' ? <rect x="4" y="1.5" width="8" height="13" rx="1.8" /> : <rect x="2.5" y="1.5" width="11" height="13" rx="1.8" />}
        <path d="M7.4 12h1.2" />
      </svg>
      {kind === 'mobile' ? 'Mobile' : 'Tablet'}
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

/** The status in the card's corner. Open is the normal one, so it shows nothing. Who and when is in the thread. */
function StatusMark({ comment: c }: { comment: CommentDTO }) {
  if (c.status === 'resolved') {
    return (
      <span class="state" title="Resolved">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M5.2 8.2l2 2 3.6-4" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </span>
    );
  }
  return c.inReview ? (
    <span class="state review" title="In review">
      <EyeIcon />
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
    <article ref={ref} class={`card${selected ? ' selected' : ''}`} aria-label={`Comment ${c.number}`} data-comment-number={c.number}>
      <button
        type="button"
        class="select"
        onClick={() => actions.select(c)}
        onMouseEnter={() => actions.highlight(c)}
        onMouseLeave={() => actions.highlight(null)}
        onFocus={() => actions.highlight(c)}
        onBlur={() => actions.highlight(null)}
        aria-label={`Show comment ${c.number} on the page${c.status === 'resolved' ? ', resolved' : c.inReview ? ', in review' : ''}`}
      >
        <Avatar name={c.authorName} src={c.authorAvatar} />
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
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3">
            <circle cx="8" cy="8" r="6.3" />
            <path d="M5.2 8.2l2 2 3.6-4" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      )}
    </article>
  );
}
