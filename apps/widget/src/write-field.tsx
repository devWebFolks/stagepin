import { MAX_ATTACHMENTS } from '@stagepin/shared/attachments';
import { MAX_MENTIONS, mentionedNames } from '@stagepin/shared/mentions';
import type { PersonDTO } from '@stagepin/shared/schemas';
import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { loadPageTools } from './auto-capture';
import { Avatar } from './avatar';
import type { PageTools } from './capture-page';
import { loadDraft, saveDraft } from './draft';
import { onEscapeFirst } from './escape';
import { FileLabel } from './file-list';
import type { Files, Picked } from './files';
import { errorMessage, SEND_SHORTCUT } from './util';

/** What someone has written: the text, its images and other files, and the ids of people it mentions. */
export type Written = { body: string; files: Picked[]; mentions: string[] };
export type LoadPeople = () => Promise<PersonDTO[]>;

type Props = {
  label: string;
  placeholder: string;
  sendLabel: string;
  /** Enter sends and Shift+Enter starts a new line. Ctrl or Cmd with Enter always sends: see sendOnShortcut. */
  enterSends: boolean;
  /** What else the form needs, such as the name and email, is there. */
  ready: boolean;
  textRef: RefObject<HTMLTextAreaElement | null>;
  files: Files;
  loadPeople: LoadPeople;
  /** Where unsent text is kept, see draft.ts. */
  draftFor: string;
  onSend: (written: Written) => Promise<void>;
  /** Shown when sending fails without a reason of its own. */
  failed: string;
  tools?: ComponentChildren;
};

/** The "@na" being typed right before the caret. Names have spaces, so it runs on until nobody matches. */
const TYPING = /(?:^|[^\p{L}\p{N}_.])@([^\n@]{0,40})$/u;

function matching(people: PersonDTO[], query: string): PersonDTO[] {
  const q = query.toLowerCase();
  return people.filter((p) => {
    const name = p.name.toLowerCase();
    return name.startsWith(q) || name.split(/\s+/).some((word) => word.startsWith(q));
  });
}

const icon = { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;

/**
 * The field of a new comment and of a reply. One line at first; once there is something in
 * it, a row of tools appears under the text: files, emoji and @, as in Figma.
 */
export function WriteField({ label, placeholder, sendLabel, enterSends, ready, textRef, files, loadPeople, draftFor, onSend, failed, tools }: Props) {
  const [body, setBody] = useState(() => loadDraft(draftFor));
  const [caret, setCaret] = useState(0);
  const [emoji, setEmoji] = useState(false);
  const [people, setPeople] = useState<PersonDTO[] | null>(null);
  const [active, setActive] = useState(0);
  /** Where the "@" is that was dismissed with Esc, so the list does not come back for it. */
  const [dismissed, setDismissed] = useState(-1);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** People chosen from the list: with two people of one name, only the chosen one is meant. */
  const chosen = useRef(new Map<string, string>());
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);

  // Before anything else can close the form.
  useLayoutEffect(() => saveDraft(draftFor, body), [body]);

  const typed = TYPING.exec(body.slice(0, caret));
  const at = typed ? caret - typed[1]!.length - 1 : -1;
  const asking = typed !== null && at !== dismissed;
  const withoutMe = (list: PersonDTO[]) => list.filter((p) => !p.isYou);
  const others = withoutMe(people ?? []);
  const found = asking ? matching(others, typed[1]!) : [];
  // With nothing to offer it only speaks up right after the "@".
  const listed = asking && !emoji && people !== null && (found.length > 0 || typed[1] === '');
  const current = Math.min(active, found.length - 1);

  useEffect(() => {
    if (!asking || people) return;
    loadPeople().then(
      (list) => alive.current && setPeople(list),
      () => alive.current && setPeople([]),
    );
  }, [asking]);
  useEffect(() => setActive(0), [typed?.[1], at]);

  // Grows with the text, up to the height set in the styles.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [body]);

  /** Where the caret goes once the new text is in the field. */
  const moveTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (moveTo.current === null) return;
    textRef.current?.focus({ preventScroll: true });
    textRef.current?.setSelectionRange(moveTo.current, moveTo.current);
    moveTo.current = null;
  }, [body]);

  const put = (from: number, to: number, text: string) => {
    const next = body.slice(0, from) + text + body.slice(to);
    if (next.length > 5000) return;
    moveTo.current = from + text.length;
    setBody(next);
    setCaret(from + text.length);
  };
  const insert = (text: string) => {
    const el = textRef.current;
    put(el?.selectionStart ?? body.length, el?.selectionEnd ?? body.length, text);
  };
  const choose = (person: PersonDTO) => {
    chosen.current.set(person.id, person.name);
    const space = body[caret] === ' ' ? '' : ' ';
    put(at, caret, `@${person.name}${space}`);
  };

  const closePopup = () => {
    setEmoji(false);
    if (asking) setDismissed(at);
    textRef.current?.focus({ preventScroll: true });
  };
  const popup = emoji || listed;
  const latest = useRef(closePopup);
  latest.current = closePopup;
  // In place before the next key press, as Esc must not reach the popover around the field.
  useLayoutEffect(() => {
    if (!popup) return;
    const root = rootRef.current!.getRootNode();
    const outside = (e: Event) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setEmoji(false);
      setDismissed(at);
    };
    root.addEventListener('pointerdown', outside);
    const release = onEscapeFirst(() => latest.current());
    return () => {
      root.removeEventListener('pointerdown', outside);
      release();
    };
  }, [popup, at]);

  const busy = sending || files.adding;
  const full = files.list.length >= MAX_ATTACHMENTS;
  const pictures = files.list.filter((f) => f.url !== undefined);
  const documents = files.list.filter((f) => f.name !== undefined);
  const canSend = ready && !busy && (body.trim().length > 0 || files.list.length > 0);
  const send = async () => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    files.setError(null);
    try {
      // Text brought back from before may mention people the list was not loaded for yet.
      const others = withoutMe(people ?? (body.includes('@') ? await loadPeople().catch(() => []) : []));
      const names = mentionedNames(body, others.map((p) => p.name));
      const picked = new Set([...chosen.current.values()]);
      const mentions = others.filter((p) => names.has(p.name) && (!picked.has(p.name) || chosen.current.has(p.id))).map((p) => p.id);
      // Files can go alone: this stands for them in lists, mails and Slack.
      const text = body.trim() || `See the ${documents.length > 0 ? 'file' : 'image'}${files.list.length > 1 ? 's' : ''}`;
      await onSend({ body: text, files: files.list, mentions: mentions.slice(0, MAX_MENTIONS) });
      saveDraft(draftFor, '');
      if (!alive.current) return;
      setBody('');
      setCaret(0);
      setEmoji(false);
      chosen.current.clear();
      files.clear();
    } catch (err) {
      if (alive.current) setError(errorMessage(err, failed));
    } finally {
      if (alive.current) setSending(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing || e.metaKey || e.ctrlKey) return;
    if (listed && found.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation(); // the focus trap around the popover wants Tab too
        choose(found[current]!);
        return;
      }
    }
    if (e.key === 'Enter' && enterSends && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  const removeButton = (picked: Picked, what: string) => (
    <button
      type="button"
      class="remove"
      aria-label={`Remove ${what}`}
      title="Remove"
      disabled={busy}
      onClick={() => {
        files.remove(picked);
        textRef.current?.focus({ preventScroll: true });
      }}
    >
      <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
        <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
      </svg>
    </button>
  );
  const follow = (el: HTMLTextAreaElement) => setCaret(el.selectionStart);
  const problem = error ?? files.error;
  return (
    <div ref={rootRef} class="write-wrap">
      <div class="write">
        <textarea
          ref={textRef}
          aria-label={label}
          aria-autocomplete="list"
          aria-controls={listed ? 'people-list' : undefined}
          aria-activedescendant={listed && found.length > 0 ? `person-${current}` : undefined}
          placeholder={placeholder}
          rows={1}
          maxLength={5000}
          value={body}
          onInput={(e) => {
            setBody(e.currentTarget.value);
            follow(e.currentTarget);
            setDismissed(-1);
          }}
          onKeyUp={(e) => follow(e.currentTarget)}
          onClick={(e) => follow(e.currentTarget)}
          onKeyDown={onKeyDown}
        />
        {pictures.length > 0 && (
          <ul class="picked" aria-label="Images to attach">
            {pictures.map((picked, i) => (
              <li key={picked.url}>
                <img src={picked.url} alt={`Image ${i + 1} to attach`} />
                {removeButton(picked, `image ${i + 1}`)}
              </li>
            ))}
          </ul>
        )}
        {documents.length > 0 && (
          <ul class="picked-files" aria-label="Files to attach">
            {documents.map((picked, i) => (
              <li key={i} class="file">
                <FileLabel name={picked.name} size={picked.blob.size} />
                {removeButton(picked, picked.name)}
              </li>
            ))}
          </ul>
        )}
        {/* No list of types: phones and unknown endings make a mess of it. What cannot be added is told after. */}
        <input
          ref={fileRef}
          type="file"
          multiple
          class="visually-hidden"
          tabIndex={-1}
          aria-label="Choose files"
          onChange={(e) => {
            void files.attach(Array.from(e.currentTarget.files ?? []));
            e.currentTarget.value = '';
          }}
        />
        <div class="write-tools">
          <button
            type="button"
            class="tool"
            aria-label="Attach files"
            title={full ? `Up to ${MAX_ATTACHMENTS} files` : 'Attach files, up to 10 MB in total'}
            disabled={busy || full}
            onClick={() => fileRef.current?.click()}
          >
            <svg {...icon}>
              <path d="M13.6 7.4l-5.7 5.7a3.5 3.5 0 0 1-5-5l5.9-5.8a2.3 2.3 0 0 1 3.3 3.3l-5.8 5.8a1.15 1.15 0 0 1-1.7-1.6l5.3-5.3" />
            </svg>
          </button>
          <button type="button" class={`tool${emoji ? ' on' : ''}`} aria-label="Emoji" title="Emoji" aria-haspopup="dialog" aria-expanded={emoji} onClick={() => setEmoji(!emoji)}>
            <svg {...icon}>
              <circle cx="8" cy="8" r="6.3" />
              <path d="M5.3 9.6a3.2 3.2 0 0 0 5.4 0M6 6.2v.4M10 6.2v.4" />
            </svg>
          </button>
          <button
            type="button"
            class="tool"
            aria-label="Mention someone"
            title="Mention someone"
            onClick={() => {
              setEmoji(false);
              setDismissed(-1);
              const before = body.slice(0, textRef.current?.selectionStart ?? body.length);
              insert(/[\p{L}\p{N}_.]$/u.test(before) ? ' @' : '@');
            }}
          >
            <svg {...icon}>
              <circle cx="8" cy="8" r="2.6" />
              <path d="M10.6 5.4v3.4a1.7 1.7 0 0 0 3.4 0V8a6 6 0 1 0-2.4 4.8" />
            </svg>
          </button>
          {(files.list.length > 0 || files.adding) && (
            <span class="count" role="status" aria-label={files.adding ? undefined : `${files.list.length} of ${MAX_ATTACHMENTS} files`}>
              {files.adding ? 'Adding…' : `${files.list.length}/${MAX_ATTACHMENTS}`}
            </span>
          )}
          {tools}
        </div>
        <button type="button" class="send" aria-label={sendLabel} title={`${sendLabel} (${enterSends ? 'Enter' : SEND_SHORTCUT})`} aria-keyshortcuts="Meta+Enter Control+Enter" aria-busy={sending} disabled={!canSend} onClick={() => void send()}>
          {sending ? (
            <span class="spinner" />
          ) : (
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 12.5v-9M4 7l4-4 4 4" />
            </svg>
          )}
        </button>
      </div>
      {problem && (
        <div class="error" role="alert">
          {problem}
        </div>
      )}
      {emoji && (
        <EmojiPicker
          onPick={(e) => {
            setEmoji(false);
            insert(e);
          }}
        />
      )}
      {listed && (
        <Popup class="people-pop">
          {found.length === 0 ? (
            <p class="muted">Nobody else is here yet</p>
          ) : (
            <ul id="people-list" role="listbox" aria-label="People">
              {found.map((p, i) => (
                <Person key={p.id} id={`person-${i}`} person={p} active={i === current} onPick={() => choose(p)} />
              ))}
            </ul>
          )}
        </Popup>
      )}
    </div>
  );
}

function Person({ id, person, active, onPick }: { id: string; person: PersonDTO; active: boolean; onPick: () => void }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <li
      ref={ref}
      id={id}
      role="option"
      aria-selected={active}
      // The field keeps the focus and the caret.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
    >
      <Avatar name={person.name} src={person.avatarUrl} />
      <span class="name">{person.name}</span>
      <span class="muted">{person.isMember ? 'Team' : 'Guest'}</span>
    </li>
  );
}

/** Opens above the field, or below it when there is more room there. */
function Popup({ class: name, children, ...rest }: { class: string; children: ComponentChildren; role?: 'dialog'; 'aria-label'?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ down: boolean; room: number }>({ down: false, room: 280 });
  useLayoutEffect(() => {
    const field = ref.current!.parentElement!.getBoundingClientRect();
    const above = field.top;
    const below = window.innerHeight - field.bottom;
    const down = above < 260 && below > above;
    setPlace({ down, room: Math.max(120, (down ? below : above) - 16) });
  }, []);
  return (
    <div ref={ref} class={`pop ${name}${place.down ? ' down' : ''}`} style={{ maxHeight: `${Math.min(280, place.room)}px` }} {...rest}>
      {children}
    </div>
  );
}

function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Loaded with Comment mode, so it is there by now.
  const [list, setList] = useState<PageTools['EMOJI']>([]);
  useLayoutEffect(() => void loadPageTools().then((tools) => setList(tools.EMOJI), () => undefined), []);
  useLayoutEffect(() => ref.current?.querySelector('button')?.focus({ preventScroll: true }), [list]);
  // Arrows walk the grid; its width in columns depends on the size of the buttons.
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = Array.from(ref.current!.querySelectorAll('button'));
    const from = all.indexOf(e.target as HTMLButtonElement);
    let to = all[from + Math.sign(step)];
    if (Math.abs(step) === 2) {
      const box = all[from]!.getBoundingClientRect();
      const row = all.filter((b) => Math.abs(b.getBoundingClientRect().left - box.left) < 2);
      to = row[row.indexOf(all[from]!) + Math.sign(step)];
    }
    to?.focus();
  };
  return (
    <Popup class="emoji-pop" role="dialog" aria-label="Emoji">
      <div ref={ref} onKeyDown={onKeyDown}>
        {list.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <p class="muted">{group.title}</p>
            <div class="emoji-grid">
              {group.items.map(([emoji, name]) => (
                <button key={emoji} type="button" tabIndex={emoji === list[0]!.items[0]![0] ? 0 : -1} aria-label={name} title={name} onClick={() => onPick(emoji)}>
                  {emoji}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Popup>
  );
}
