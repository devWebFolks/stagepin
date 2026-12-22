import { PlusIcon } from 'lucide-react';

/** The plus of a primary "add" button: blue on a white circle, so the action reads at a glance. */
export function AddIcon() {
  return (
    <span data-icon="inline-start" className="flex size-5 items-center justify-center rounded-full bg-primary-foreground text-primary" aria-hidden="true">
      <PlusIcon className="size-3.5" strokeWidth={3} />
    </span>
  );
}
