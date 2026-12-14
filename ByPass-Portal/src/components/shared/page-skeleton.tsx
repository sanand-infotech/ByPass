import { Skeleton } from "@/components/ui/skeleton"

/** Loading placeholder shaped like a PageHeader + stat tiles + list card, so navigation feels instant. */
export function PageSkeleton({ stats = 4, rows = 6, toolbar = true }: { stats?: number; rows?: number; toolbar?: boolean }) {
  return (
    <div
      className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-5 p-4 md:gap-6 md:p-6"
      aria-busy="true"
      aria-label="Loading"
    >
      <div className="bg-card border-border/80 flex items-center gap-4 rounded-2xl border p-5 md:p-6">
        <Skeleton className="size-11 rounded-xl" />
        <div className="grid flex-1 gap-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="hidden h-9 w-28 rounded-lg sm:block" />
      </div>
      {stats > 0 ? (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
          {Array.from({ length: stats }, (_, i) => (
            <div key={i} className="bg-card border-border/80 grid gap-3 rounded-2xl border p-4">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-14" />
              <Skeleton className="h-3 w-32" />
            </div>
          ))}
        </div>
      ) : null}
      <div className="bg-card border-border/80 overflow-hidden rounded-2xl border">
        {toolbar ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div className="flex gap-1.5">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-8 w-20 rounded-full" />
              ))}
            </div>
            <Skeleton className="h-9 w-64 rounded-full" />
          </div>
        ) : null}
        <div className="divide-y">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-3 p-4">
              <Skeleton className="size-9 rounded-full" />
              <div className="grid flex-1 gap-1.5">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-1/5" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
