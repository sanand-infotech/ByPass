import Link from "next/link"
import type { Metadata } from "next"
import { ChevronLeft, ChevronRight, History, RefreshCw } from "lucide-react"
import { format } from "date-fns"

import { Button } from "@/components/ui/button"
import { DateRangeFilter } from "@/components/shared/date-range-filter"
import { formatRange, resolveDateRange } from "@/lib/dates/range"
import { TripHistoryTable } from "@/components/trip-history/trip-history-table"
import { requireFeature } from "@/lib/auth/require-feature"
import { getTripsHistory, TRIP_HISTORY_PAGE_SIZE } from "@/lib/data/trip-history"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Trips History" }

function todayStr() {
  return format(new Date(), "yyyy-MM-dd")
}

function parsePage(value: string | string[] | undefined) {
  const n = Number(Array.isArray(value) ? value[0] : value)
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

export default async function PastTripsPage({ searchParams }: PageProps<"/past-trips">) {
  const user = await requireFeature("dispatch")
  const params = await searchParams
  const range = resolveDateRange(params, todayStr(), "today")
  const { from, to } = range
  const rangeParams: Record<string, string> = range.preset === "custom" ? { from, to } : { range: range.preset }
  const page = parsePage(params.page)

  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const { trips, hasMore } = await getTripsHistory(user.orgId, from, page, to)

  const prevHref = `/past-trips?${new URLSearchParams({ ...rangeParams, page: String(page - 1) })}`
  const nextHref = `/past-trips?${new URLSearchParams({ ...rangeParams, page: String(page + 1) })}`

  return (
    <PageShell>
      <PageHeader
        icon={History}
        eyebrow="Dispatch"
        title="Trips History"
        description={
          <>
            {trips.length}
            {hasMore ? "+" : ""} completed trip{trips.length === 1 ? "" : "s"} · {formatRange(from, to)}
          </>
        }
        actions={<><div className="flex items-center gap-2">
          <DateRangeFilter from={from} to={to} preset={range.preset} />
          <Button variant="outline" size="icon" asChild>
            <Link href={`/past-trips?${new URLSearchParams(rangeParams)}`} aria-label="Refresh">
              <RefreshCw className="size-4" />
            </Link>
          </Button>
        </div></>}
      />

      <TripHistoryTable trips={trips} />

      <div className="flex items-center justify-center gap-4">
        <Button variant="outline" size="sm" disabled={page <= 1} asChild={page > 1}>
          {page > 1 ? (
            <Link href={prevHref}>
              <ChevronLeft className="size-4" />
              Prev
            </Link>
          ) : (
            <>
              <ChevronLeft className="size-4" />
              Prev
            </>
          )}
        </Button>
        <span className="text-muted-foreground text-xs">
          Page {page} · {TRIP_HISTORY_PAGE_SIZE} per page
        </span>
        <Button variant="outline" size="sm" disabled={!hasMore} asChild={hasMore}>
          {hasMore ? (
            <Link href={nextHref}>
              Next
              <ChevronRight className="size-4" />
            </Link>
          ) : (
            <>
              Next
              <ChevronRight className="size-4" />
            </>
          )}
        </Button>
      </div>
    </PageShell>
  )
}
