import { BRAND } from '@stagepin/shared/brand';

/** The product's mark, the same file as the favicon. */
export function Logo({ withName = true }: { withName?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <img src={`${import.meta.env.BASE_URL}brand/stagepin.svg`} alt={withName ? '' : BRAND.name} className="size-6" />
      {withName && <span>{BRAND.name}</span>}
    </span>
  );
}
