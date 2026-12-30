import { BRAND } from '@stagepin/shared/brand';

/** The product's mark, the same file as the favicon, and its name. Side by side they are the logo. */
export function Logo({ withName = true }: { withName?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.25">
      <img src={`${import.meta.env.BASE_URL}brand/bitmorepop.svg`} alt={withName ? '' : BRAND.name} className="size-6" />
      {withName && (
        <span>
          <img src={`${import.meta.env.BASE_URL}brand/bitmorepop-wordmark.svg`} alt={BRAND.name} className="h-6 w-auto max-w-none" />
        </span>
      )}
    </span>
  );
}
