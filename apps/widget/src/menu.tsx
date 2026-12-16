import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { useFocusTrap } from './focus';

type Props = { label: string; class: string; onClose: () => void; children: ComponentChildren };

/** Up and down arrows move between the items, round the ends too. */
function stepItems(e: KeyboardEvent) {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (step === 0 || !(e.currentTarget instanceof HTMLElement)) return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
  const at = items.findIndex((item) => item === e.target);
  e.preventDefault();
  items[(Math.max(at, step < 0 ? 0 : -1) + step + items.length) % items.length]?.focus();
}

/** A small menu by its button. A click anywhere else, the page included, or Esc closes it. */
export function Menu({ label, class: className, onClose, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape: onClose });
  return (
    <>
      <div class="menu-catch" onClick={onClose} />
      <div ref={ref} class={`menu ${className}`} role="menu" aria-label={label} tabIndex={-1} onKeyDown={stepItems}>
        {children}
      </div>
    </>
  );
}
