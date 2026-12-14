import Link from "next/link"
import type { Metadata } from "next"
import { Ban, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react"
import { format } from "date-fns"

import { Button } from "@/components/ui/button"
import { DeclinedTripsFilters } from "@/components/declined-trips/declined-trips-filters"
import { DeclinedTripsTable } from "@/components/declined-trips/declined-trips-table"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDispatch } from "@/lib/auth/permissions"
import { DECLINED_TRIPS_PAGE_SIZE, getDeclinedTrips } from "@/lib/data/declined-trips"
import { resolveDateRange } from "@/lib/dates/range"
import { getAssignableDrivers } from "@/lib/data/trips"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Declined Trips" }

function todayStr() {
  return format(new Date(), "yyyy-MM-dd")
}

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

function parsePage(value: string | string[] | undefined) {
  const n = Number(one(value))
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

export default async function DeclinedTripsPage({
  searchParams,
}: PageProps<"/declined-trips">) {
  const user = await requireFeature("dispatch")
  const params = await searchParams

  const today = todayStr()
  const range = resolveDateRange(params, today, "today")
  const startDate = range.from
  const endDate = range.to
  const unresolvedOnly = one(params.unresolved) === "1"
  const cancelledByDriverId = Number(one(params.cancelledBy)) || undefined
  const acceptedByDriverId = Number(one(params.acceptedBy)) || undefined
  const page = parsePage(params.page)

  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const canEdit = canControlDispatch(user)
  const [{ items, hasMore }, drivers] = await Promise.all([
    getDeclinedTrips(
      user.orgId,
      { startDate, endDate, unresolvedOnly, cancelledByDriverId, acceptedByDriverId },
      page
    ),
    getAssignableDrivers(user.orgId),
  ])

  function pageHref(targetPage: number) {
    const p = new URLSearchParams({
      from: startDate,
      to: endDate,
      ...(unresolvedOnly ? { unresolved: "1" } : {}),
      ...(cancelledByDriverId ? { cancelledBy: String(cancelledByDriverId) } : {}),
      ...(acceptedByDriverId ? { acceptedBy: String(acceptedByDriverId) } : {}),
      page: String(targetPage),
    })
    return `/declined-trips?${p.toString()}`
  }

  return (
    <PageShell>
      <PageHeader
        icon={Ban}
        eyebrow="Dispatch"
        title="Declined Trips"
        description={<>{items.length} trip{items.length === 1 ? "" : "s"} in this range</>}
        actions={<><Button variant="outline" size="icon" asChild>
          <Link href={pageHref(1)}>
            <RefreshCw className="size-4" />
          </Link>
        </Button></>}
      />

      <DeclinedTripsFilters
        startDate={startDate}
        endDate={endDate}
        preset={range.preset}
        unresolvedOnly={unresolvedOnly}
        cancelledByDriverId={cancelledByDriverId}
        acceptedByDriverId={acceptedByDriverId}
        drivers={drivers}
      />

      <DeclinedTripsTable items={items} drivers={drivers} canEdit={canEdit} />

      <div className="flex items-center justify-center gap-4">
        <Button variant="outline" size="sm" disabled={page <= 1} asChild={page > 1}>
          {page > 1 ? (
            <Link href={pageHref(page - 1)}>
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
          Page {page} · {DECLINED_TRIPS_PAGE_SIZE} per page
        </span>
        <Button variant="outline" size="sm" disabled={!hasMore} asChild={hasMore}>
          {hasMore ? (
            <Link href={pageHref(page + 1)}>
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
