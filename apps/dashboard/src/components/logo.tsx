import { BRAND } from '@stagepin/shared/brand';

/** The pin from the widget: a bubble whose sharp corner marks the spot. */
export function Logo({ withName = true }: { withName?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <span aria-hidden="true" className="size-5 rounded-[50%_50%_50%_0] bg-primary" />
      {withName && BRAND.name}
    </span>
  );
}
