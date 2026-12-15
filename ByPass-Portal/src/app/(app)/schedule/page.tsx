import type { Metadata } from "next"
import { CalendarDays } from "lucide-react"

import { DateRangeFilter } from "@/components/shared/date-range-filter"
import { ScheduleView } from "@/components/schedule/schedule-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDispatch } from "@/lib/auth/permissions"
import { serverToday } from "@/lib/data/dashboard"
import { getAssignableDrivers } from "@/lib/data/trips"
import { getDriverPullInfo, getScheduleTrips, SCHEDULE_LIMIT } from "@/lib/data/schedule"
import { formatRange, resolveDateRange } from "@/lib/dates/range"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Schedule" }

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v
}

export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  const user = await requireFeature("dispatch")
  const params = await searchParams
  // ?range= / ?from=&to=, and the older single-day ?date= links still work.
  const range = resolveDateRange(params, serverToday().dateStr, "today")
  const multiDay = range.from !== range.to
  const selectedDriverId = Number(one(params.driver)) || undefined
  const showCancelled = one(params.cancelled) === "1"

  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const canEdit = canControlDispatch(user)
  const [trips, drivers, pullInfo] = await Promise.all([
    getScheduleTrips(user.orgId, range, selectedDriverId, showCancelled),
    getAssignableDrivers(user.orgId),
    selectedDriverId ? getDriverPullInfo(user.orgId, selectedDriverId) : Promise.resolve(null),
  ])

  const count = `${trips.length}${trips.length >= SCHEDULE_LIMIT ? "+" : ""} trip${trips.length === 1 ? "" : "s"}`

  return (
    <PageShell>
      <PageHeader
        icon={CalendarDays}
        eyebrow="Dispatch"
        title="Schedule"
        description={<>{multiDay ? `${count} · ${formatRange(range.from, range.to)}` : `${count} on this day`}</>}
        actions={<DateRangeFilter from={range.from} to={range.to} preset={range.preset} />}
      />

      <ScheduleView
        trips={trips}
        drivers={drivers}
        canEdit={canEdit}
        multiDay={multiDay}
        date={multiDay ? undefined : range.from}
        selectedDriverId={selectedDriverId}
        showCancelled={showCancelled}
        pullInfo={pullInfo}
      />
    </PageShell>
  )
}
