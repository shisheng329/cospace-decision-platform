export function RouteLoading({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`mx-auto w-full max-w-7xl px-4 ${compact ? "py-4" : "py-8"}`} role="status" aria-live="polite">
      <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
        <div className="h-1 w-full animate-pulse bg-blue-600" />
        <div className="space-y-3 p-5">
          <div className="h-4 w-40 animate-pulse rounded bg-slate-200" />
          <div className="h-8 w-72 max-w-full animate-pulse rounded bg-slate-100" />
          <div className="grid gap-3 pt-2 sm:grid-cols-3">
            <div className="h-20 animate-pulse rounded bg-slate-100" />
            <div className="h-20 animate-pulse rounded bg-slate-100" />
            <div className="h-20 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      </div>
      <span className="sr-only">Loading page</span>
    </div>
  );
}
