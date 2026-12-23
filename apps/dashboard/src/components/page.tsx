import type { ReactNode } from 'react';
import { SITE_GRID } from '@/components/site-card';
import { Skeleton } from '@/components/ui/skeleton';

/** Title row of a page: heading, a line of context, and the page's main action. */
export function PageHeader({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <div className="mt-1 text-sm text-muted-foreground">{description}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-16 text-center">
      <div className="mb-2 flex size-12 items-center justify-center rounded-full rounded-bl-md bg-brand text-primary-foreground [&_svg]:size-5" aria-hidden="true">
        {icon}
      </div>
      <p className="font-medium">{title}</p>
      {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** A page with nothing on it yet: a drawing, what will be here, and how to start. */
export function EmptyPage({ art, title, action, children }: { art: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-[calc(100svh-12rem)] flex-col items-center justify-center py-8 text-center">
      <div className="w-56 sm:w-64">{art}</div>
      <h2 className="mt-6 text-xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 max-w-md text-balance text-muted-foreground">{children}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

/** Placeholder rows while a table loads, so the page does not jump. */
export function TableSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}

/** Placeholder cards while the sites load. */
export function CardsSkeleton() {
  return (
    <div className={SITE_GRID} role="status" aria-label="Loading">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex flex-col rounded-xl border bg-card">
          <Skeleton className="aspect-[1200/630] w-full rounded-t-xl rounded-b-none" />
          <div className="flex flex-col gap-2 px-4 py-3.5">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm text-destructive" role="alert">
      {children}
    </p>
  );
}
