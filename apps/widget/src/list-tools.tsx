import { useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { isFiltered, type CommentFilters } from '@stagepin/shared/comment-list';
import { line } from './icons';
import { Menu } from './menu';

type Props = {
  query: string;
  filters: CommentFilters;
  onQuery: (query: string) => void;
  onFilters: (filters: CommentFilters) => void;
  /** Null when there is nothing unread. */
  onReadAll: (() => void) | null;
};

/** Search and the sort-and-filter menu above the comment list, as in Figma. */
export function ListTools({ query, filters, onQuery, onFilters, onReadAll }: Props) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const set = (change: Partial<CommentFilters>) => () => {
    setOpen(false);
    onFilters({ ...filters, ...change });
  };
  const clear = () => {
    onQuery('');
    input.current?.focus();
  };
  const filtered = isFiltered(filters);
  return (
    <>
      <div class="search" role="search">
        <svg {...line}>
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.4 10.4l3.1 3.1" />
        </svg>
        <input
          ref={input}
          type="search"
          aria-label="Search comments"
          placeholder="Search"
          autocomplete="off"
          enterkeyhint="search"
          value={query}
          onInput={(e) => onQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            // Esc empties the field first; in an empty one it closes the sidebar.
            if (e.key !== 'Escape' || !query) return;
            e.preventDefault();
            e.stopPropagation();
            onQuery('');
          }}
        />
        {query && (
          <button type="button" class="clear" aria-label="Clear search" title="Clear search" onClick={clear}>
            <svg {...line} width={12} height={12}>
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        )}
      </div>
      <div class="filter">
        <button
          type="button"
          class={`tool${open || filtered ? ' on' : ''}`}
          aria-label={filtered ? 'Sort and filter, changed' : 'Sort and filter'}
          aria-haspopup="menu"
          aria-expanded={open}
          title="Sort and filter"
          onClick={() => setOpen((v) => !v)}
        >
          <svg {...line}>
            <circle cx="8" cy="8" r="6.5" />
            <path d="M4.8 6.2h6.4M5.9 8.4h4.2M7 10.6h2" />
          </svg>
        </button>
        {open && (
          <Menu label="Sort and filter" class="filters" onClose={() => setOpen(false)}>
            <Pick role="menuitemradio" checked={filters.sort === 'newest'} onPick={set({ sort: 'newest' })}>
              Newest first
            </Pick>
            <Pick role="menuitemradio" checked={filters.sort === 'oldest'} onPick={set({ sort: 'oldest' })}>
              Oldest first
            </Pick>
            <Pick role="menuitemradio" checked={filters.sort === 'unread'} onPick={set({ sort: 'unread' })}>
              Unread first
            </Pick>
            <div class="menu-line" role="separator" />
            <Pick role="menuitemcheckbox" checked={filters.mine} onPick={set({ mine: !filters.mine })}>
              Only comments with you
            </Pick>
            <Pick role="menuitemcheckbox" checked={filters.page} onPick={set({ page: !filters.page })}>
              Only this page
            </Pick>
            <Pick role="menuitemcheckbox" checked={filters.resolvedPins} onPick={set({ resolvedPins: !filters.resolvedPins })}>
              Resolved pins on the page
            </Pick>
            {onReadAll && (
              <>
                <div class="menu-line" role="separator" />
                <Pick
                  role="menuitem"
                  onPick={() => {
                    setOpen(false);
                    onReadAll();
                  }}
                >
                  Mark all as read
                </Pick>
              </>
            )}
          </Menu>
        )}
      </div>
    </>
  );
}

type PickProps = { role: 'menuitemradio' | 'menuitemcheckbox' | 'menuitem'; checked?: boolean; onPick: () => void; children: ComponentChildren };

function Pick({ role, checked, onPick, children }: PickProps) {
  return (
    <button type="button" role={role} aria-checked={checked} class="pick" onClick={onPick}>
      <svg {...line}>{checked && <path d="M3.5 8.5l3 3 6-7" />}</svg>
      {children}
    </button>
  );
}
